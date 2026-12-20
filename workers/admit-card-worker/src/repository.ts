import { ConflictError } from '@parikshahub/shared';
import { z } from 'zod';
import type { AdmitCardPrismaClient } from '@parikshahub/database/admit-card';
import type {
  AdmitCardQueue,
  ClaimedAdmitCardJob,
  GeneratedAdmitCard,
} from './types';

const payloadSchema = z.object({
  candidateName: z.string().min(1),
  rollNumber: z.string().min(1),
  examName: z.string().min(1),
  examDate: z.iso.date(),
  centreName: z.string().min(1),
  centreAddress: z.string().min(1),
  shiftLabel: z.string().min(1),
});

interface ClaimedJobRow {
  id: string;
  candidateId: string;
  version: number;
  queueIntent: string;
  priority: number;
  correlationId: string;
  attempts: number;
  payload: unknown;
}

export interface AdmitCardWorkerRepository {
  claimJob(
    queue: AdmitCardQueue,
    workerId: string,
    now: Date,
    leaseMs: number,
  ): Promise<ClaimedAdmitCardJob | null>;
  completeJob(
    job: ClaimedAdmitCardJob,
    generated: GeneratedAdmitCard,
    workerId: string,
    now: Date,
  ): Promise<void>;
  failJob(
    job: ClaimedAdmitCardJob,
    workerId: string,
    message: string,
    retryAt: Date,
    now: Date,
    maxAttempts: number,
  ): Promise<void>;
}

export class PrismaAdmitCardWorkerRepository implements AdmitCardWorkerRepository {
  constructor(private readonly prisma: AdmitCardPrismaClient) {}

  claimJob(
    queue: AdmitCardQueue,
    workerId: string,
    now: Date,
    leaseMs: number,
  ): Promise<ClaimedAdmitCardJob | null> {
    const leaseExpiresAt = new Date(now.getTime() + leaseMs);
    return this.prisma.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<ClaimedJobRow[]>`
          WITH candidate AS (
            SELECT job."id"
            FROM "admit_card"."AdmitCardJob" job
            WHERE job."status" IN ('QUEUED', 'GENERATING')
              AND job."availableAt" <= ${now}
              AND (job."leaseExpiresAt" IS NULL OR job."leaseExpiresAt" <= ${now})
              AND (${queue} = 'ALL' OR job."queueIntent"::text = ${queue})
            ORDER BY CASE job."queueIntent" WHEN 'URGENT' THEN 0 ELSE 1 END,
                     job."priority" DESC, job."availableAt", job."createdAt", job."id"
            FOR UPDATE SKIP LOCKED
            LIMIT 1
          ),
          claimed AS (
            UPDATE "admit_card"."AdmitCardJob" job
            SET "status" = 'GENERATING',
                "leaseOwner" = ${workerId},
                "leaseExpiresAt" = ${leaseExpiresAt},
                "attempts" = job."attempts" + 1,
                "lastError" = NULL,
                "updatedAt" = ${now}
            FROM candidate
            WHERE job."id" = candidate."id"
            RETURNING job."id", job."candidateId", job."version", job."queueIntent",
                      job."priority", job."correlationId", job."attempts", job."payload"
          )
          SELECT * FROM claimed
        `;
        const row = rows[0];
        if (!row) {
          return null;
        }
        const payload = payloadSchema.safeParse(row.payload);
        if (!payload.success) {
          throw new ConflictError('Admit-card job payload is invalid', payload.error.flatten());
        }
        await tx.$executeRaw`
          INSERT INTO "admit_card"."OutboxMessage" (
            "id", "eventId", "type", "version", "correlationId", "causationId",
            "occurredAt", "producer", "payload", "createdAt", "availableAt", "attempts"
          ) VALUES (
            gen_random_uuid(), ${`admit-card-generating:${row.id}:${row.attempts}`},
            'admit-card.generating', 1, ${row.correlationId}, ${row.id},
            ${now}, 'admit-card-worker',
            ${JSON.stringify({
              jobId: row.id,
              candidateId: row.candidateId,
              version: row.version,
              attempt: row.attempts,
            })}::jsonb,
            ${now}, ${now}, 0
          )
          ON CONFLICT ("eventId") DO NOTHING
        `;
        return {
          id: row.id,
          candidateId: row.candidateId,
          version: row.version,
          queueIntent: parseQueueIntent(row.queueIntent),
          priority: row.priority,
          correlationId: row.correlationId,
          attempts: row.attempts,
          payload: payload.data,
        };
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  completeJob(
    job: ClaimedAdmitCardJob,
    generated: GeneratedAdmitCard,
    workerId: string,
    now: Date,
  ): Promise<void> {
    return this.prisma.$transaction(
      async (tx) => {
        const owned = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id"
          FROM "admit_card"."AdmitCardJob"
          WHERE "id" = ${job.id}::uuid
            AND "status" = 'GENERATING'
            AND "leaseOwner" = ${workerId}
            AND "leaseExpiresAt" > ${now}
          FOR UPDATE
        `;
        if (!owned[0]) {
          const ready = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT "id"
            FROM "admit_card"."AdmitCardJob"
            WHERE "id" = ${job.id}::uuid AND "status" = 'READY'
          `;
          if (ready[0]) {
            return;
          }
          throw new ConflictError('Admit-card job lease is no longer owned by this worker');
        }

        await tx.$queryRaw<Array<{ pg_advisory_xact_lock: null }>>`
          SELECT pg_advisory_xact_lock(hashtext(${job.candidateId}))::text
            AS "pg_advisory_xact_lock"
        `;
        const latestRows = await tx.$queryRaw<Array<{ version: number }>>`
          SELECT MAX("version")::int AS "version"
          FROM "admit_card"."AdmitCard"
          WHERE "candidateId" = ${job.candidateId}::uuid
        `;
        const completedStatus = completedCardStatus(job.version, latestRows[0]?.version ?? null);
        const existing = await tx.$queryRaw<
          Array<{
            objectKey: string;
            checksum: string;
            verificationToken: string;
            status: string;
          }>
        >`
          SELECT "objectKey", "checksum", "verificationToken", "status"
          FROM "admit_card"."AdmitCard"
          WHERE "candidateId" = ${job.candidateId}::uuid AND "version" = ${job.version}
        `;
        if (
          existing[0] &&
          (existing[0].objectKey !== generated.objectKey ||
          existing[0].checksum !== generated.checksum ||
          existing[0].verificationToken !== generated.verificationToken)
        ) {
          throw new ConflictError('Admit-card version already exists with different output');
        }
        if (!existing[0]) {
          if (completedStatus === 'READY') {
            await tx.$executeRaw`
              UPDATE "admit_card"."AdmitCard"
              SET "status" = 'REPLACED'
              WHERE "candidateId" = ${job.candidateId}::uuid
                AND "version" < ${job.version}
                AND "status" = 'READY'
            `;
          }
          await tx.$executeRaw`
            INSERT INTO "admit_card"."AdmitCard" (
              "id", "candidateId", "version", "status", "objectKey", "checksum",
              "verificationToken", "generatedAt"
            ) VALUES (
              gen_random_uuid(), ${job.candidateId}::uuid, ${job.version},
              ${completedStatus}::"admit_card"."AdmitCardStatus",
              ${generated.objectKey}, ${generated.checksum},
              ${generated.verificationToken}, ${now}
            )
          `;
        } else if (existing[0].status !== completedStatus) {
          await tx.$executeRaw`
            UPDATE "admit_card"."AdmitCard"
            SET "status" = ${completedStatus}::"admit_card"."AdmitCardStatus",
                "generatedAt" = ${now}
            WHERE "candidateId" = ${job.candidateId}::uuid AND "version" = ${job.version}
          `;
        }

        await tx.$executeRaw`
          UPDATE "admit_card"."AdmitCardJob"
          SET "status" = 'READY', "leaseOwner" = NULL, "leaseExpiresAt" = NULL,
              "lastError" = NULL, "updatedAt" = ${now}
          WHERE "id" = ${job.id}::uuid AND "leaseOwner" = ${workerId}
        `;
        await tx.$executeRaw`
          INSERT INTO "admit_card"."OutboxMessage" (
            "id", "eventId", "type", "version", "correlationId", "causationId",
            "occurredAt", "producer", "payload", "createdAt", "availableAt", "attempts"
          ) VALUES (
            gen_random_uuid(),
            ${`admit-card-${completedStatus.toLowerCase()}:${job.candidateId}:${job.version}`},
            ${completedStatus === 'READY' ? 'admit-card.ready' : 'admit-card.replaced'}, 1,
            ${job.correlationId}, ${job.id},
            ${now}, 'admit-card-worker',
            ${JSON.stringify({
              jobId: job.id,
              candidateId: job.candidateId,
              version: job.version,
              objectKey: generated.objectKey,
              checksum: generated.checksum,
              verificationToken: generated.verificationToken,
            })}::jsonb,
            ${now}, ${now}, 0
          )
          ON CONFLICT ("eventId") DO NOTHING
        `;
      },
      { isolationLevel: 'Serializable' },
    );
  }

  failJob(
    job: ClaimedAdmitCardJob,
    workerId: string,
    message: string,
    retryAt: Date,
    now: Date,
    maxAttempts: number,
  ): Promise<void> {
    const terminal = job.attempts >= maxAttempts;
    return this.prisma.$transaction(
      async (tx) => {
        const changed = await tx.$executeRaw`
          UPDATE "admit_card"."AdmitCardJob"
          SET "status" = ${terminal ? 'FAILED' : 'QUEUED'},
              "availableAt" = ${retryAt},
              "leaseOwner" = NULL, "leaseExpiresAt" = NULL,
              "lastError" = ${message}, "updatedAt" = ${now}
          WHERE "id" = ${job.id}::uuid
            AND "status" = 'GENERATING'
            AND "leaseOwner" = ${workerId}
        `;
        if (changed !== 1) {
          return;
        }
        const suffix = terminal ? 'failed' : 'requeued';
        await tx.$executeRaw`
          INSERT INTO "admit_card"."OutboxMessage" (
            "id", "eventId", "type", "version", "correlationId", "causationId",
            "occurredAt", "producer", "payload", "createdAt", "availableAt", "attempts"
          ) VALUES (
            gen_random_uuid(), ${`admit-card-${suffix}:${job.id}:${job.attempts}`},
            ${terminal ? 'admit-card.failed' : 'admit-card.requeued'}, 1,
            ${job.correlationId}, ${job.id}, ${now}, 'admit-card-worker',
            ${JSON.stringify({
              jobId: job.id,
              candidateId: job.candidateId,
              version: job.version,
              attempt: job.attempts,
              error: message,
              retryAt: terminal ? null : retryAt.toISOString(),
            })}::jsonb,
            ${now}, ${now}, 0
          )
          ON CONFLICT ("eventId") DO NOTHING
        `;
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }
}

function parseQueueIntent(value: string): Exclude<AdmitCardQueue, 'ALL'> {
  if (value !== 'URGENT' && value !== 'BULK') {
    throw new ConflictError('Admit-card job contains an unsupported queue intent');
  }
  return value;
}

export function completedCardStatus(
  completedVersion: number,
  maximumStoredVersion: number | null,
): 'READY' | 'REPLACED' {
  return maximumStoredVersion !== null && maximumStoredVersion > completedVersion
    ? 'REPLACED'
    : 'READY';
}
