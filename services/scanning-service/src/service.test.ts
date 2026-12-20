import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import type {
  BatchProgress,
  BatchRecord,
  ChunkRecord,
  ManifestChunk,
  ScanningActor,
} from './types';
import { canonicalManifestHash, type ScanningRepository } from './repository';
import { ScanningService } from './service';

const actor: ScanningActor = { role: 'ScanOperator', userId: 'hub-one' };
const clock = { now: () => new Date('2026-12-20T00:00:00.000Z') };
const chunks = [
  Buffer.from('chunk-zero'),
  Buffer.from('chunk-one'),
];
const manifest = chunks.map((data, chunkIndex) => ({
  chunkIndex,
  checksum: checksum(data),
  sizeBytes: data.length,
}));

describe('ScanningService resumable uploads', () => {
  test('resumes by missing chunk, verifies bytes, and idempotently re-uploads a duplicate', async () => {
    const repository = new MemoryScanningRepository(manifest);
    const objects = new Map<string, Buffer>();
    const service = new ScanningService(
      repository,
      {
        readIfPresent: async (key) => objects.get(key) ?? null,
        put: async (key, data) => { objects.set(key, data); },
      },
      clock,
    );
    const createInput = {
      hubId: actor.userId,
      batchKey: 'same-batch',
      manifestHash: canonicalManifestHash(manifest),
      chunks: [...manifest].reverse(),
    };
    const created = await service.createBatch(
      createInput,
      { correlationId: 'correlation' },
      actor,
    );
    const duplicateBatch = await service.createBatch(
      { ...createInput },
      { correlationId: 'correlation-duplicate' },
      actor,
    );
    expect(duplicateBatch.batch.id).toBe(created.batch.id);
    expect(created.missingChunks).toEqual([0, 1]);

    const upload = (chunkIndex: number, data: Buffer) => service.uploadChunk(
      created.batch.id,
      {
        chunkIndex,
        checksum: checksum(data),
        sizeBytes: data.length,
        dataBase64: data.toString('base64'),
      },
      actor,
    );
    await upload(1, chunks[1] as Buffer);
    expect((await service.getProgress(created.batch.id, actor)).missingChunks).toEqual([0]);
    const first = await upload(0, chunks[0] as Buffer);
    const duplicate = await upload(0, chunks[0] as Buffer);

    expect(first.duplicate).toBe(false);
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.chunk.id).toBe(first.chunk.id);
    expect(duplicate.progress.missingChunks).toEqual([]);
    await expect(service.completeBatch(
      created.batch.id,
      { correlationId: 'correlation' },
      actor,
    )).resolves.toMatchObject({ batch: { status: 'ASSEMBLING' } });
  });

  test('rejects checksum or size mismatch and cannot redefine a duplicate batch', async () => {
    const repository = new MemoryScanningRepository(manifest);
    const objects = new Map<string, Buffer>();
    const service = new ScanningService(
      repository,
      {
        readIfPresent: async (key) => objects.get(key) ?? null,
        put: async (key, data) => { objects.set(key, data); },
      },
      clock,
    );
    const input = {
      hubId: actor.userId,
      batchKey: 'same-batch',
      manifestHash: canonicalManifestHash(manifest),
      chunks: manifest,
    };
    const progress = await service.createBatch(input, { correlationId: 'first' }, actor);
    const corrupt = Buffer.from('chunk-zero-corrupt');

    await expect(service.uploadChunk(progress.batch.id, {
      chunkIndex: 0,
      checksum: manifest[0]?.checksum ?? '',
      sizeBytes: corrupt.length,
      dataBase64: corrupt.toString('base64'),
    }, actor)).rejects.toThrow('does not match the batch manifest');
    await expect(service.uploadChunk(progress.batch.id, {
      chunkIndex: 0,
      checksum: manifest[0]?.checksum ?? '',
      sizeBytes: manifest[0]?.sizeBytes ?? 0,
      dataBase64: corrupt.toString('base64'),
    }, actor)).rejects.toThrow('does not match the declared size');
    await expect(service.createBatch(
      { ...input, manifestHash: checksum(Buffer.from('different')), chunks: manifest },
      { correlationId: 'different' },
      actor,
    )).rejects.toThrow('Manifest hash does not match');
  });
});

class MemoryScanningRepository implements ScanningRepository {
  private record: BatchRecord | null = null;
  private readonly chunkRecords = new Map<number, ChunkRecord>();

  constructor(private readonly manifest: ManifestChunk[]) {}

  listBatches(): Promise<{ items: []; total: number }> {
    return Promise.resolve({ items: [], total: this.record ? 1 : 0 });
  }

  async createBatch(input: Parameters<ScanningRepository['createBatch']>[0]): Promise<BatchRecord> {
    if (this.record && this.record.batchKey === input.batchKey) {
      if (
        this.record.manifestHash !== input.manifestHash ||
        canonicalManifestHash(this.record.manifest) !== input.manifestHash
      ) {
        throw new Error('Duplicate batch key has different manifest');
      }
      return this.record;
    }
    this.record = {
      id: 'batch-one',
      hubId: input.hubId,
      batchKey: input.batchKey,
      manifestHash: input.manifestHash,
      totalChunks: input.totalChunks,
      status: 'RECEIVING',
      correlationId: input.correlationId,
      manifest: [...input.manifest],
      createdAt: clock.now(),
      completedAt: null,
    };
    return this.record;
  }

  findBatch(): Promise<BatchRecord> {
    if (!this.record) return Promise.reject(new Error('Missing batch'));
    return Promise.resolve(this.record);
  }

  async getProgress(): Promise<BatchProgress> {
    const batch = await this.findBatch();
    const uploadedChunks = [...this.chunkRecords.keys()].sort();
    return {
      batch,
      uploadedChunks,
      missingChunks: this.manifest.map((chunk) => chunk.chunkIndex)
        .filter((index) => !this.chunkRecords.has(index)),
      objectChecked: false,
    };
  }

  getChunk(_batchId: string, index: number): Promise<ChunkRecord | null> {
    return Promise.resolve(this.chunkRecords.get(index) ?? null);
  }

  recordChunk(input: Parameters<ScanningRepository['recordChunk']>[0]): Promise<ChunkRecord> {
    const existing = this.chunkRecords.get(input.chunkIndex);
    if (existing) return Promise.resolve(existing);
    const created: ChunkRecord = {
      ...input,
      id: `chunk-${input.chunkIndex}`,
      uploadedAt: clock.now(),
    };
    this.chunkRecords.set(input.chunkIndex, created);
    return Promise.resolve(created);
  }

  async requestAssembly(): Promise<BatchRecord> {
    const batch = await this.findBatch();
    batch.status = 'ASSEMBLING';
    return batch;
  }

  ensureHubAccess(): Promise<void> {
    return Promise.resolve();
  }

  assertBatchAccess(): Promise<BatchRecord> {
    return this.findBatch();
  }
}

function checksum(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}
