import { createHash } from 'node:crypto';
import { ConflictError, ForbiddenError, NotFoundError } from '@parikshahub/shared';
import { ScanningPrismaClient } from '@parikshahub/database/scanning';
import type {
  BatchProgress,
  BatchListInput,
  BatchListItem,
  BatchRecord,
  ChunkRecord,
  ManifestChunk,
} from './types';

export interface CreateBatchRecordInput {
  hubId: string;
  batchKey: string;
  manifestHash: string;
  totalChunks: number;
  manifest: ManifestChunk[];
  correlationId: string;
}

export interface RecordChunkInput {
  batchId: string;
  chunkIndex: number;
  checksum: string;
  sizeBytes: number;
  objectKey: string;
}

export interface ScanningRepository {
  listBatches(input: BatchListInput): Promise<{ items: BatchListItem[]; total: number }>;
  createBatch(input: CreateBatchRecordInput, now: Date): Promise<BatchRecord>;
  findBatch(batchId: string): Promise<BatchRecord>;
  getProgress(batchId: string): Promise<BatchProgress>;
  getChunk(batchId: string, chunkIndex: number): Promise<ChunkRecord | null>;
  recordChunk(input: RecordChunkInput, now: Date): Promise<ChunkRecord>;
  requestAssembly(
    batchId: string,
    correlationId: string,
    now: Date,
    chunkCount: number,
  ): Promise<BatchRecord>;
  ensureHubAccess(
    hubId: string,
    actor: { role: 'ScanOperator' | 'ExamAdmin'; userId: string },
    now: Date,
  ): Promise<void>;
  assertBatchAccess(
    batchId: string,
    actor: { role: 'ScanOperator' | 'ExamAdmin'; userId: string },
  ): Promise<BatchRecord>;
}

interface BatchRow {
  id: string;
  hubId: string;
  batchKey: string;
  manifestHash: string | null;
  totalChunks: number;
  status: BatchRecord['status'];
  correlationId: string;
  manifest: ManifestChunk[];
  createdAt: Date;
  completedAt: Date | null;
}

interface ChunkRow {
  id: string;
  batchId: string;
  chunkIndex: number;
  checksum: string;
  sizeBytes: number;
  objectKey: string;
  uploadedAt: Date;
}

export class PrismaScanningRepository implements ScanningRepository {
  constructor(private readonly prisma: ScanningPrismaClient) {}

  async ensureHubAccess(
    hubId: string,
    actor: { role: 'ScanOperator' | 'ExamAdmin'; userId: string },
    now: Date,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "scanning"."Hub" WHERE "id" = ${hubId}
      `;
      if (actor.role === 'ScanOperator' && hubId !== actor.userId) {
        const mappings = await tx.$queryRaw<Array<{ operatorId: string }>>`
          SELECT "operatorId"
          FROM "scanning"."HubOperatorLink"
          WHERE "hubId" = ${hubId} AND "operatorId" = ${actor.userId}
        `;
        if (mappings.length === 0) {
          throw new ForbiddenError('Scanning operators can access only their own or explicitly mapped hub');
        }
      }
      if (existing.length === 0) {
        await tx.$executeRaw`
          INSERT INTO "scanning"."Hub" ("id","createdBy","createdAt")
          VALUES (${hubId},${actor.userId},${now})
          ON CONFLICT ("id") DO NOTHING
        `;
      }
      if (actor.role === 'ScanOperator') {
        await tx.$executeRaw`
          INSERT INTO "scanning"."HubOperatorLink" ("hubId","operatorId","boundAt")
          VALUES (${hubId},${actor.userId},${now})
          ON CONFLICT ("hubId","operatorId") DO NOTHING
        `;
      }
    });
  }

  async assertBatchAccess(
    batchId: string,
    actor: { role: 'ScanOperator' | 'ExamAdmin'; userId: string },
  ): Promise<BatchRecord> {
    const batch = await this.findBatch(batchId);
    if (actor.role === 'ExamAdmin') return batch;
    const links = await this.prisma.$queryRaw<Array<{ operatorId: string }>>`
      SELECT "operatorId"
      FROM "scanning"."HubOperatorLink"
      WHERE "hubId" = ${batch.hubId} AND "operatorId" = ${actor.userId}
    `;
    if (links.length === 0) {
      throw new ForbiddenError('The batch belongs to another scanning hub');
    }
    return batch;
  }

  async listBatches(
    input: BatchListInput,
  ): Promise<{ items: BatchListItem[]; total: number }> {
    const where = {
      hubId: input.hubId,
      status: input.status,
      ...(input.batchKey
        ? { batchKey: { contains: input.batchKey, mode: 'insensitive' as const } }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.uploadBatch.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
      }),
      this.prisma.uploadBatch.count({ where }),
    ]);
    const counts = await this.prisma.uploadChunk.groupBy({
      by: ['batchId'],
      where: { batchId: { in: rows.map((row) => row.id) } },
      _count: { _all: true },
    });
    const countByBatch = new Map(counts.map((count) => [count.batchId, count._count._all]));
    return {
      items: rows.map((row) => ({
        ...row,
        manifest: row.manifest as unknown as ManifestChunk[],
        uploadedChunkCount: countByBatch.get(row.id) ?? 0,
      })),
      total,
    };
  }

  async createBatch(input: CreateBatchRecordInput, now: Date): Promise<BatchRecord> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO "scanning"."UploadBatch"
          ("id","hubId","batchKey","manifestHash","manifest","totalChunks","status","correlationId",
           "assemblyAttempts","createdAt")
        VALUES
          (gen_random_uuid(),${input.hubId},${input.batchKey},${input.manifestHash},
           ${JSON.stringify(input.manifest)}::jsonb,
           ${input.totalChunks},'RECEIVING',${input.correlationId},0,${now})
        ON CONFLICT ("hubId","batchKey") DO NOTHING
      `;
      const rows = await tx.$queryRaw<BatchRow[]>`
        SELECT "id","hubId","batchKey","manifestHash","manifest","totalChunks","status",
               "correlationId","createdAt","completedAt"
        FROM "scanning"."UploadBatch"
        WHERE "hubId" = ${input.hubId} AND "batchKey" = ${input.batchKey}
      `;
      const batch = rows[0];
      if (!batch) {
        throw new ConflictError('Batch creation did not produce a resumable record');
      }
      if (
        batch.manifestHash !== input.manifestHash ||
        batch.totalChunks !== input.totalChunks ||
        canonicalManifestHash(batch.manifest) !== input.manifestHash
      ) {
        throw new ConflictError(
          'The batch key is already associated with a different manifest',
        );
      }
      return batch;
    }, { isolationLevel: 'ReadCommitted' });
  }

  async findBatch(batchId: string): Promise<BatchRecord> {
    const rows = await this.prisma.$queryRaw<BatchRow[]>`
      SELECT "id","hubId","batchKey","manifestHash","manifest","totalChunks","status",
             "correlationId","createdAt","completedAt"
      FROM "scanning"."UploadBatch"
      WHERE "id" = ${batchId}::uuid
    `;
    const batch = rows[0];
    if (!batch) {
      throw new NotFoundError('Upload batch not found');
    }
    return batch;
  }

  async getProgress(batchId: string): Promise<BatchProgress> {
    const batch = await this.findBatch(batchId);
    const chunks = await this.prisma.$queryRaw<Array<{ chunkIndex: number }>>`
      SELECT "chunkIndex"
      FROM "scanning"."UploadChunk"
      WHERE "batchId" = ${batchId}::uuid
      ORDER BY "chunkIndex"
    `;
    const uploadedChunks = chunks.map((chunk) => chunk.chunkIndex);
    const uploaded = new Set(uploadedChunks);
    return {
      batch,
      uploadedChunks,
      missingChunks: Array.from({ length: batch.totalChunks }, (_, index) => index)
        .filter((index) => !uploaded.has(index)),
      objectChecked: false,
    };
  }

  async getChunk(batchId: string, chunkIndex: number): Promise<ChunkRecord | null> {
    const rows = await this.prisma.$queryRaw<ChunkRow[]>`
      SELECT "id","batchId","chunkIndex","checksum","sizeBytes","objectKey","uploadedAt"
      FROM "scanning"."UploadChunk"
      WHERE "batchId" = ${batchId}::uuid AND "chunkIndex" = ${chunkIndex}
    `;
    return rows[0] ?? null;
  }

  recordChunk(input: RecordChunkInput, now: Date): Promise<ChunkRecord> {
    return this.prisma.$transaction(async (tx) => {
      const batches = await tx.$queryRaw<Array<{ status: string }>>`
        SELECT "status"
        FROM "scanning"."UploadBatch"
        WHERE "id" = ${input.batchId}::uuid
        FOR UPDATE
      `;
      if (batches.length === 0) {
        throw new NotFoundError('Upload batch not found');
      }
      if (batches[0]?.status !== 'RECEIVING') {
        throw new ConflictError('Chunks cannot be added after assembly has started');
      }
      const existing = await tx.$queryRaw<ChunkRow[]>`
        SELECT "id","batchId","chunkIndex","checksum","sizeBytes","objectKey","uploadedAt"
        FROM "scanning"."UploadChunk"
        WHERE "batchId" = ${input.batchId}::uuid AND "chunkIndex" = ${input.chunkIndex}
      `;
      if (existing[0]) {
        if (
          existing[0].checksum !== input.checksum ||
          existing[0].sizeBytes !== input.sizeBytes ||
          existing[0].objectKey !== input.objectKey
        ) {
          throw new ConflictError('Chunk index is already associated with different content');
        }
        return existing[0];
      }
      await tx.$executeRaw`
        INSERT INTO "scanning"."UploadChunk"
          ("id","batchId","chunkIndex","checksum","sizeBytes","objectKey","uploadedAt")
        VALUES
          (gen_random_uuid(),${input.batchId}::uuid,${input.chunkIndex},
           ${input.checksum},${input.sizeBytes},${input.objectKey},${now})
        ON CONFLICT ("batchId","chunkIndex") DO NOTHING
      `;
      const rows = await tx.$queryRaw<ChunkRow[]>`
        SELECT "id","batchId","chunkIndex","checksum","sizeBytes","objectKey","uploadedAt"
        FROM "scanning"."UploadChunk"
        WHERE "batchId" = ${input.batchId}::uuid AND "chunkIndex" = ${input.chunkIndex}
      `;
      const chunk = rows[0];
      if (!chunk) {
        throw new ConflictError('Concurrent chunk upload could not be resolved');
      }
      if (chunk.checksum !== input.checksum || chunk.objectKey !== input.objectKey) {
        throw new ConflictError('Chunk index is already associated with different content');
      }
      return chunk;
    }, { isolationLevel: 'ReadCommitted' });
  }

  requestAssembly(
    batchId: string,
    correlationId: string,
    now: Date,
    chunkCount: number,
  ): Promise<BatchRecord> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<BatchRow[]>`
        SELECT "id","hubId","batchKey","manifestHash","manifest","totalChunks","status",
               "correlationId","createdAt","completedAt"
        FROM "scanning"."UploadBatch"
        WHERE "id" = ${batchId}::uuid
        FOR UPDATE
      `;
      const batch = rows[0];
      if (!batch) {
        throw new NotFoundError('Upload batch not found');
      }
      if (batch.status !== 'RECEIVING') {
        return batch;
      }
      if (chunkCount !== batch.totalChunks) {
        throw new ConflictError(`Batch is missing ${batch.totalChunks - chunkCount} chunks`);
      }
      const eventId = createHash('sha256')
        .update(`batch-assembly:${batch.id}:${batch.manifestHash ?? ''}`)
        .digest('hex');
      await tx.$executeRaw`
        UPDATE "scanning"."UploadBatch"
        SET "status" = 'ASSEMBLING',
            "assemblyStartedAt" = ${now},
            "lastError" = NULL
        WHERE "id" = ${batchId}::uuid
      `;
      await tx.outboxMessage.create({
        data: {
          eventId,
          type: 'scanning.batch.assembly-requested',
          version: 1,
          correlationId,
          causationId: `upload-batch:${batch.id}`,
          occurredAt: now,
          producer: 'scanning-service',
          payload: {
            batchId: batch.id,
            hubId: batch.hubId,
            batchKey: batch.batchKey,
            manifestHash: batch.manifestHash,
            totalChunks: batch.totalChunks,
          },
          createdAt: now,
          availableAt: now,
        },
      });
      const updated = await tx.$queryRaw<BatchRow[]>`
        SELECT "id","hubId","batchKey","manifestHash","manifest","totalChunks","status",
               "correlationId","createdAt","completedAt"
        FROM "scanning"."UploadBatch"
        WHERE "id" = ${batchId}::uuid
      `;
      const result = updated[0];
      if (!result) {
        throw new ConflictError('Batch assembly transition could not be read');
      }
      return result;
    }, { isolationLevel: 'ReadCommitted' });
  }
}

export function canonicalManifestHash(chunks: ManifestChunk[]): string {
  return createHash('sha256')
    .update([...chunks].sort((left, right) => left.chunkIndex - right.chunkIndex).map((chunk) =>
      `${chunk.chunkIndex}:${chunk.checksum}:${chunk.sizeBytes}`).join('\n'))
    .digest('hex');
}
