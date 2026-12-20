import { createHash } from 'node:crypto';
import { ConflictError } from '@parikshahub/shared';
import { Prisma, ScanningPrismaClient } from '@parikshahub/database/scanning';
import type {
  AnswerSheetInput,
  AssemblyResult,
  BatchLease,
  ScanningWorkerRepository,
  UploadChunk,
} from './types';

interface LeaseRow {
  id: string;
  hubId: string;
  batchKey: string;
  manifestHash: string | null;
  totalChunks: number;
  correlationId: string;
  assemblyAttempts: number;
}

export class PrismaScanningWorkerRepository implements ScanningWorkerRepository {
  constructor(private readonly prisma: ScanningPrismaClient) {}

  claimBatch(workerId: string, now: Date, leaseUntil: Date): Promise<BatchLease | null> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<LeaseRow[]>`
        SELECT "id","hubId","batchKey","manifestHash","totalChunks",
               "correlationId","assemblyAttempts"
        FROM "scanning"."UploadBatch"
        WHERE "status" = 'ASSEMBLING'
          AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= ${now})
        ORDER BY "createdAt"
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      `;
      const row = rows[0];
      if (!row || !row.manifestHash) {
        return null;
      }
      const nextAttempt = row.assemblyAttempts + 1;
      await tx.$executeRaw`
        UPDATE "scanning"."UploadBatch"
        SET "leaseOwner" = ${workerId},
            "leaseExpiresAt" = ${leaseUntil},
            "assemblyAttempts" = ${nextAttempt}
        WHERE "id" = ${row.id}::uuid AND "status" = 'ASSEMBLING'
      `;
      return {
        id: row.id,
        hubId: row.hubId,
        batchKey: row.batchKey,
        manifestHash: row.manifestHash,
        totalChunks: row.totalChunks,
        correlationId: row.correlationId,
        attempt: nextAttempt,
      };
    }, { isolationLevel: 'ReadCommitted' });
  }

  async getChunks(batchId: string): Promise<UploadChunk[]> {
    return this.prisma.$queryRaw<UploadChunk[]>`
      SELECT "chunkIndex","checksum","sizeBytes","objectKey"
      FROM "scanning"."UploadChunk"
      WHERE "batchId" = ${batchId}::uuid
      ORDER BY "chunkIndex"
    `;
  }

  completeAssembly(
    lease: BatchLease,
    sheets: AnswerSheetInput[],
    workerId: string,
    now: Date,
  ): Promise<AssemblyResult> {
    return this.prisma.$transaction(async (tx) => {
      const owners = await tx.$queryRaw<Array<{ status: string }>>`
        SELECT "status"
        FROM "scanning"."UploadBatch"
        WHERE "id" = ${lease.id}::uuid
          AND "leaseOwner" = ${workerId}
          AND "status" = 'ASSEMBLING'
        FOR UPDATE
      `;
      if (owners.length === 0) {
        throw new ConflictError('Assembly lease expired or was replaced');
      }

      let uniqueSheetCount = 0;
      const outboxRows: Array<{
        eventId: string;
        type: string;
        version: number;
        correlationId: string;
        causationId: string;
        occurredAt: Date;
        producer: string;
        payload: Prisma.InputJsonObject;
        createdAt: Date;
        availableAt: Date;
      }> = [];

      for (const sheet of sheets) {
        const inserted = await tx.$executeRaw`
          INSERT INTO "scanning"."AnswerSheet"
            ("id","candidateId","batchId","contentHash","objectKey","status","receivedAt")
          VALUES
            (gen_random_uuid(),${sheet.candidateId}::uuid,${lease.id}::uuid,
             ${sheet.contentHash},${sheet.objectKey},'RECEIVED',${now})
          ON CONFLICT ("contentHash") DO NOTHING
        `;
        const existing = await tx.$queryRaw<Array<{
          id: string;
          candidateId: string;
          contentHash: string;
          objectKey: string;
        }>>`
          SELECT "id","candidateId","contentHash","objectKey"
          FROM "scanning"."AnswerSheet"
          WHERE "contentHash" = ${sheet.contentHash}
        `;
        const answerSheet = existing[0];
        if (!answerSheet) {
          throw new ConflictError('Sheet insert did not produce a content-addressed record');
        }
        if (
          answerSheet.candidateId !== sheet.candidateId ||
          answerSheet.objectKey !== sheet.objectKey
        ) {
          throw new ConflictError(
            'Content hash collision or duplicate sheet metadata mismatch',
          );
        }

        await tx.$executeRaw`
          INSERT INTO "scanning"."SheetOccurrence"
            ("id","batchId","answerSheetId","sequenceIndex","contentHash","candidateId","createdAt")
          VALUES
            (gen_random_uuid(),${lease.id}::uuid,${answerSheet.id}::uuid,
             ${sheet.sequenceIndex},${sheet.contentHash},${sheet.candidateId}::uuid,${now})
          ON CONFLICT ("batchId","sequenceIndex") DO NOTHING
        `;

        if (inserted === 1) {
          uniqueSheetCount += 1;
          outboxRows.push({
            eventId: deterministicEventId('sheet', sheet.contentHash),
            type: 'scanning.sheet.received',
            version: 1,
            correlationId: lease.correlationId,
            causationId: `upload-batch:${lease.id}`,
            occurredAt: now,
            producer: 'scanning-worker',
            payload: {
              sheetId: answerSheet.id,
              batchId: lease.id,
              candidateId: sheet.candidateId,
              contentHash: sheet.contentHash,
              objectKey: sheet.objectKey,
              hubId: lease.hubId,
              batchKey: lease.batchKey,
              shiftId: sheet.shiftId,
              answers: sheet.answers,
            },
            createdAt: now,
            availableAt: now,
          });
        }
      }

      if (outboxRows.length > 0) {
        await tx.outboxMessage.createMany({ data: outboxRows, skipDuplicates: true });
      }
      await tx.outboxMessage.createMany({
        data: {
          eventId: deterministicEventId('batch-complete', lease.id),
          type: 'scanning.batch.completed',
          version: 1,
          correlationId: lease.correlationId,
          causationId: `upload-batch:${lease.id}`,
          occurredAt: now,
          producer: 'scanning-worker',
          payload: {
            batchId: lease.id,
            hubId: lease.hubId,
            batchKey: lease.batchKey,
            sheetCount: sheets.length,
            uniqueSheetCount,
          },
          createdAt: now,
          availableAt: now,
        },
        skipDuplicates: true,
      });
      await tx.$executeRaw`
        UPDATE "scanning"."UploadBatch"
        SET "status" = 'COMPLETE',
            "completedAt" = ${now},
            "leaseOwner" = NULL,
            "leaseExpiresAt" = NULL,
            "lastError" = NULL
        WHERE "id" = ${lease.id}::uuid
      `;
      return {
        batchId: lease.id,
        sheetCount: sheets.length,
        uniqueSheetCount,
        duplicateSheetCount: sheets.length - uniqueSheetCount,
      };
    }, { isolationLevel: 'ReadCommitted' });
  }

  failAssembly(
    lease: BatchLease,
    workerId: string,
    error: string,
    now: Date,
    maxAttempts: number,
  ): Promise<void> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "scanning"."UploadBatch"
        WHERE "id" = ${lease.id}::uuid
          AND "leaseOwner" = ${workerId}
          AND "status" = 'ASSEMBLING'
        FOR UPDATE
      `;
      if (rows.length === 0) {
        return;
      }
      const permanent = lease.attempt >= maxAttempts;
      const retryDelayMs = permanent
        ? 0
        : Math.min(60_000, 1_000 * 2 ** Math.min(lease.attempt - 1, 6));
      await tx.$executeRaw`
        UPDATE "scanning"."UploadBatch"
        SET "status" = ${permanent ? 'FAILED' : 'ASSEMBLING'},
            "leaseOwner" = NULL,
            "leaseExpiresAt" = ${permanent ? null : new Date(now.getTime() + retryDelayMs)},
            "lastError" = ${error}
        WHERE "id" = ${lease.id}::uuid
      `;
      if (permanent) {
        await tx.outboxMessage.createMany({
          data: {
            eventId: deterministicEventId('batch-failed', lease.id),
            type: 'scanning.batch.failed',
            version: 1,
            correlationId: lease.correlationId,
            causationId: `upload-batch:${lease.id}`,
            occurredAt: now,
            producer: 'scanning-worker',
            payload: { batchId: lease.id, attempts: lease.attempt, error },
            createdAt: now,
            availableAt: now,
          },
          skipDuplicates: true,
        });
      }
    }, { isolationLevel: 'ReadCommitted' });
  }
}

function deterministicEventId(kind: string, identity: string): string {
  return createHash('sha256').update(`${kind}:${identity}`).digest('hex');
}
