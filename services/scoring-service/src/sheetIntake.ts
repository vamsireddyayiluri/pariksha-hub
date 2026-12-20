import { createHash } from 'node:crypto';
import { QUEUE_NAMES } from '@parikshahub/config';
import { Prisma, ScoringPrismaClient } from '@parikshahub/database/scoring';
import {
  sheetReceivedEventSchema,
  type EventEnvelope,
  type SheetReceivedPayload,
} from '@parikshahub/events';
import { ConflictError, type Clock } from '@parikshahub/shared';
import type { Channel } from 'amqplib';
import type { Logger } from 'pino';
import { z } from 'zod';
import { scoreAnswers, type AnswerKeyQuestion } from './engine';

const questionSchema = z.object({
  questionNumber: z.number().int().positive(),
  status: z.enum(['ACTIVE', 'DROPPED']),
  correctOptions: z.array(z.string().trim().min(1)).default([]),
});

export type SheetIntakeStatus =
  | 'PENDING_ANSWERS'
  | 'QUEUED'
  | 'RUNNING'
  | 'SCORED'
  | 'QUARANTINED'
  | 'FAILED';

export interface SheetIntakeResult {
  duplicate: boolean;
  status: SheetIntakeStatus;
  sheetId: string;
  jobId: string | null;
}

interface IntakeJob {
  id: string;
  status: SheetIntakeStatus;
  answers: Prisma.JsonValue | null;
  shiftId: string | null;
  sheetId: string;
  candidateId: string;
  sourceImageHash: string;
  sourceImageObjectKey: string;
  attempts: number;
  correlationId: string;
}

interface AnswerKeyRow {
  version: number;
  answers: Prisma.JsonValue;
}

export class SheetScoringIntake {
  readonly queueName = QUEUE_NAMES.scoringScanSheets;

  constructor(
    private readonly prisma: ScoringPrismaClient,
    private readonly clock: Clock,
    private readonly logger: Logger,
  ) {}

  async consume(envelope: EventEnvelope): Promise<SheetIntakeResult> {
    const parsed = sheetReceivedEventSchema.parse(envelope);
    const payload = parsed.payload;
    const occurredAt = this.clock.now();
    return this.prisma.$transaction(async (tx) => {
      const inbox = await tx.inboxMessage.findUnique({ where: { eventId: parsed.eventId } });
      if (inbox) {
        const jobs = await tx.$queryRaw<Array<{ status: SheetIntakeStatus; jobId: string | null }>>`
          SELECT job."status", job."id" AS "jobId"
          FROM "scoring"."SheetCandidateLink" link
          LEFT JOIN "scoring"."SheetScoringJob" job ON job."linkId" = link."id"
          WHERE link."sheetId" = ${payload.sheetId}::uuid
        `;
        return {
          duplicate: true,
          status: jobs[0]?.status ?? 'QUARANTINED',
          sheetId: payload.sheetId,
          jobId: jobs[0]?.jobId ?? null,
        };
      }

      const matching = await tx.$queryRaw<Array<{
        id: string;
        sheetId: string;
        candidateId: string;
        contentHash: string;
        objectKey: string;
      }>>`
        SELECT "id","sheetId","candidateId","contentHash","objectKey"
        FROM "scoring"."SheetCandidateLink"
        WHERE "sheetId" = ${payload.sheetId}::uuid
           OR "contentHash" = ${payload.contentHash}
        FOR UPDATE
      `;
      if (matching.some((row) =>
        row.sheetId !== payload.sheetId ||
        row.candidateId !== payload.candidateId ||
        row.contentHash !== payload.contentHash ||
        row.objectKey !== payload.objectKey)) {
        throw new ConflictError('Scanning sheet conflicts with an existing candidate linkage');
      }

      const shiftId = payload.shiftId ?? inferShift(payload.batchKey);
      const status = !shiftId
        ? 'QUARANTINED'
        : payload.answers
          ? 'QUEUED'
          : 'PENDING_ANSWERS';
      const links = await tx.$queryRaw<Array<{ id: string }>>`
        INSERT INTO "scoring"."SheetCandidateLink" (
          "id","sheetId","candidateId","sourceBatchId","hubId","batchKey","shiftId",
          "contentHash","objectKey","firstSeenAt"
        )
        VALUES (
          gen_random_uuid(),${payload.sheetId}::uuid,${payload.candidateId}::uuid,
          ${payload.batchId}::uuid,${payload.hubId},${payload.batchKey ?? null},
          ${shiftId},${payload.contentHash},${payload.objectKey},${occurredAt}
        )
        ON CONFLICT ("sheetId") DO UPDATE
        SET "sheetId" = EXCLUDED."sheetId"
        RETURNING "id"
      `;
      const linkId = links[0]?.id;
      if (!linkId) throw new ConflictError('Unable to persist scanned sheet linkage');
      const jobs = await tx.$queryRaw<Array<{ id: string; status: SheetIntakeStatus }>>`
        INSERT INTO "scoring"."SheetScoringJob" (
          "id","linkId","eventId","status","answers","createdAt","updatedAt",
          "lastError","correlationId"
        )
        VALUES (
          gen_random_uuid(),${linkId}::uuid,${parsed.eventId},${status}::"scoring"."SheetScoringStatus",
          ${payload.answers ? JSON.stringify(payload.answers) : null}::jsonb,
          ${occurredAt},${occurredAt},
          ${status === 'QUARANTINED' ? 'Sheet event has no resolvable shift ID' : null},
          ${parsed.correlationId}
        )
        ON CONFLICT ("linkId") DO UPDATE SET "linkId" = EXCLUDED."linkId"
        RETURNING "id","status"
      `;
      await tx.inboxMessage.create({
        data: { eventId: parsed.eventId, type: parsed.type, consumedAt: occurredAt },
      });
      return {
        duplicate: false,
        status: jobs[0]?.status ?? 'QUARANTINED',
        sheetId: payload.sheetId,
        jobId: jobs[0]?.id ?? null,
      };
    }, { isolationLevel: 'Serializable' });
  }

  async processOne(workerId: string, leaseMs: number): Promise<boolean> {
    const now = this.clock.now();
    const leaseExpiresAt = new Date(now.getTime() + leaseMs);
    const claimed = await this.prisma.$queryRaw<IntakeJob[]>`
      WITH candidate AS (
        SELECT job."id"
        FROM "scoring"."SheetScoringJob" job
        WHERE job."status" IN ('QUEUED'::"scoring"."SheetScoringStatus",
                              'RUNNING'::"scoring"."SheetScoringStatus")
          AND (job."leaseExpiresAt" IS NULL OR job."leaseExpiresAt" <= ${now})
        ORDER BY job."createdAt", job."id"
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      UPDATE "scoring"."SheetScoringJob" job
      SET "status" = 'RUNNING'::"scoring"."SheetScoringStatus",
          "leaseOwner" = ${workerId},
          "leaseExpiresAt" = ${leaseExpiresAt},
          "attempts" = job."attempts" + 1,
          "updatedAt" = ${now}
      FROM candidate, "scoring"."SheetCandidateLink" link
      WHERE job."id" = candidate."id" AND link."id" = job."linkId"
      RETURNING job."id",job."status",job."answers",job."attempts",job."correlationId",
                link."shiftId",link."sheetId",
                link."candidateId",link."contentHash" AS "sourceImageHash",
                link."objectKey" AS "sourceImageObjectKey"
    `;
    const job = claimed[0];
    if (!job) return false;

    try {
      if (!job.shiftId || !job.answers || typeof job.answers !== 'object' || Array.isArray(job.answers)) {
        throw new ConflictError('Sheet scoring job is missing shift or OCR answers');
      }
      const keys = await this.prisma.$queryRaw<AnswerKeyRow[]>`
        SELECT "version","answers"
        FROM "scoring"."AnswerKeyVersion"
        WHERE "shiftId" = ${job.shiftId}
          AND "status" = 'FINAL'::"scoring"."AnswerKeyStatus"
        ORDER BY "version" DESC
        LIMIT 1
      `;
      const key = keys[0];
      if (!key) throw new ConflictError(`No final answer key exists for shift ${job.shiftId}`);
      const questions = questionSchema.array().parse(key.answers) as AnswerKeyQuestion[];
      const answers = z.record(z.string(), z.string().nullable()).parse(job.answers);
      const scored = scoreAnswers({
        sheetId: job.sheetId,
        sourceImageHash: job.sourceImageHash,
        sourceImageObjectKey: job.sourceImageObjectKey,
        shiftId: job.shiftId,
        answerKeyVersion: key.version,
        questions,
        answers,
      });
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`
          UPDATE "scoring"."SheetScoringJob"
          SET "status" = 'SCORED'::"scoring"."SheetScoringStatus",
              "answerKeyVersion" = ${key.version},
              "rawMarkQuarter" = ${scored.rawMarkQuarter},
              "wrongAnswers" = ${scored.wrongAnswers},
              "explanation" = ${JSON.stringify(scored.explanation)}::jsonb,
              "leaseOwner" = NULL,
              "leaseExpiresAt" = NULL,
              "lastError" = NULL,
              "updatedAt" = ${this.clock.now()},
              "scoredAt" = ${this.clock.now()}
          WHERE "id" = ${job.id}::uuid AND "leaseOwner" = ${workerId}
        `;
        const eventId = createHash('sha256').update(`sheet-scored:${job.sheetId}:${key.version}`).digest('hex');
        await tx.outboxMessage.createMany({
          data: {
            eventId,
            type: 'scoring.sheet.scored',
            version: 1,
            correlationId: job.correlationId,
            causationId: `scanned-sheet:${job.sheetId}`,
            occurredAt: this.clock.now(),
            producer: 'scoring-worker',
            payload: {
              sheetId: job.sheetId,
              candidateId: job.candidateId,
              shiftId: job.shiftId,
              answerKeyVersion: key.version,
              rawMarkQuarter: scored.rawMarkQuarter,
              wrongAnswers: scored.wrongAnswers,
            },
            createdAt: now,
            availableAt: now,
          },
          skipDuplicates: true,
        });
      });
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Sheet scoring failed';
      const terminal = job.attempts >= 5;
      const retryAt = new Date(
        now.getTime() + Math.min(60_000, 1_000 * 2 ** Math.min(job.attempts - 1, 6)),
      );
      await this.prisma.$executeRaw`
        UPDATE "scoring"."SheetScoringJob"
        SET "status" = ${terminal ? 'FAILED' : 'QUEUED'}::"scoring"."SheetScoringStatus",
            "lastError" = ${message.slice(0, 4000)},
            "leaseOwner" = NULL,
            "leaseExpiresAt" = ${terminal ? null : retryAt},
            "updatedAt" = ${this.clock.now()}
        WHERE "id" = ${job.id}::uuid AND "leaseOwner" = ${workerId}
      `;
      this.logger.error(
        {
          err: error,
          correlationId: job.correlationId,
          jobId: job.id,
          sheetId: job.sheetId,
          terminal,
          attempt: job.attempts,
        },
        terminal ? 'sheet scoring failed permanently' : 'sheet scoring failed, retry scheduled',
      );
      return true;
    }
  }
}

function inferShift(batchKey: string | null | undefined): string | null {
  if (!batchKey) return null;
  const shift = batchKey.split('|')[2]?.trim();
  return shift ? shift.slice(0, 40) : null;
}

export function validateSheetReceivedEnvelope(raw: unknown) {
  return sheetReceivedEventSchema.parse(raw);
}

export type { SheetReceivedPayload, Channel };
