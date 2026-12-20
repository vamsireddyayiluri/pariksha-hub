import { createHash } from 'node:crypto';
import { createLogger } from '@parikshahub/shared';
import { describe, expect, test } from 'vitest';
import type {
  BatchLease,
  ObjectStore,
  ScanningWorkerRepository,
  UploadChunk,
} from './types';
import { ScanningWorker } from './worker';

const sheetBytes = Buffer.from('sheet-image');
const sheetHash = hash(sheetBytes);
const manifestLine = JSON.stringify({
  candidateId: '11111111-1111-4111-8111-111111111111',
  contentHash: sheetHash,
  dataBase64: sheetBytes.toString('base64'),
  shiftId: 'shift-one',
  answers: { '1': 'A' },
});
const firstHalf = Buffer.from(manifestLine.slice(0, 80));
const secondHalf = Buffer.from(manifestLine.slice(80));

describe('ScanningWorker recovery and duplicate redelivery', () => {
  test('expired crashed lease is reclaimed after missing-object failure and completes once', async () => {
    const repository = new StatefulScanningRepository([
      {
        chunkIndex: 0,
        checksum: hash(firstHalf),
        sizeBytes: firstHalf.length,
        objectKey: 'chunks/0',
      },
      {
        chunkIndex: 1,
        checksum: hash(secondHalf),
        sizeBytes: secondHalf.length,
        objectKey: 'chunks/1',
      },
    ]);
    const objects = new Map<string, Buffer>([['chunks/0', firstHalf]]);
    const objectStore: ObjectStore = {
      readIfPresent: async (key) => objects.get(key) ?? null,
      put: async (key, data) => { objects.set(key, data); },
    };
    let currentTime = new Date('2026-12-20T00:00:00.000Z').getTime();
    const clock = { now: () => new Date(currentTime) };
    const makeWorker = (id: string) => new ScanningWorker(
      repository,
      objectStore,
      clock,
      createLogger(id, 'silent'),
      id,
      { leaseMilliseconds: 1_000, pollMilliseconds: 0, maxAttempts: 3 },
    );

    repository.preclaimFromCrash('crashed', clock.now(), 1_000);
    currentTime += 1_001;
    objects.set('chunks/1', secondHalf);
    expect(await makeWorker('worker-a').processNext()).toBe(true);
    expect(repository.completed).toHaveLength(1);
    expect(repository.completed[0]?.sheetRecords).toHaveLength(1);

    expect(await makeWorker('worker-b').processNext()).toBe(false);
    expect(repository.completed).toHaveLength(1);
    expect(objects.get(`answer-sheets/${sheetHash}`)).toEqual(sheetBytes);
  });

  test('detects missing, corrupt and resumed duplicate chunk states', async () => {
    const bytes = Buffer.from('resume-data');
    const chunk: UploadChunk = {
      chunkIndex: 0,
      checksum: hash(bytes),
      sizeBytes: bytes.length,
      objectKey: 'resume/0',
    };
    const repository = new StatefulScanningRepository([chunk]);
    const objects = new Map<string, Buffer>();
    const worker = new ScanningWorker(
      repository,
      {
        readIfPresent: async (key) => objects.get(key) ?? null,
        put: async (key, data) => { objects.set(key, data); },
      },
      { now: () => new Date('2026-12-20T00:00:00Z') },
      createLogger('resume-worker', 'silent'),
      'resume-worker',
      { leaseMilliseconds: 1_000, pollMilliseconds: 0, maxAttempts: 3 },
    );

    await worker.processNext();
    expect(repository.failures.at(-1)?.error).toContain('object is missing');
    objects.set(chunk.objectKey, Buffer.from('bad'));
    repository.releaseForRetry();
    await worker.processNext();
    expect(repository.failures.at(-1)?.error).toContain('object is corrupt');
    objects.set(chunk.objectKey, bytes);
    repository.releaseForRetry();
    await worker.processNext();
    expect(repository.failures.at(-1)?.error).toContain('invalid JSON');
  });
});

class StatefulScanningRepository implements ScanningWorkerRepository {
  readonly completed: Array<{ sheetRecords: unknown[] }> = [];
  readonly failures: Array<{ error: string }> = [];
  private owner: string | null = null;
  private leaseUntil = 0;
  private attempts = 0;
  private complete = false;

  constructor(private readonly chunks: UploadChunk[]) {}

  preclaimFromCrash(workerId: string, now: Date, leaseMs: number): void {
    this.owner = workerId;
    this.leaseUntil = now.getTime() + leaseMs;
    this.attempts += 1;
  }

  releaseForRetry(): void {
    this.owner = null;
    this.leaseUntil = 0;
    this.complete = false;
  }

  claimBatch(workerId: string, now: Date, leaseUntil: Date): Promise<BatchLease | null> {
    if (this.complete || (this.owner !== null && this.leaseUntil > now.getTime())) {
      return Promise.resolve(null);
    }
    this.owner = workerId;
    this.leaseUntil = leaseUntil.getTime();
    this.attempts += 1;
    return Promise.resolve({
      id: 'batch-1',
      hubId: 'hub-1',
      batchKey: 'exam|district|shift-one|run',
      manifestHash: hash(Buffer.concat(this.chunks.map((chunk) => Buffer.from(chunk.checksum)))),
      totalChunks: this.chunks.length,
      correlationId: 'correlation',
      attempt: this.attempts,
    });
  }

  getChunks(): Promise<UploadChunk[]> {
    return Promise.resolve([...this.chunks]);
  }

  completeAssembly(
    lease: BatchLease,
    sheets: Parameters<ScanningWorkerRepository['completeAssembly']>[1],
    workerId: string,
  ) {
    if (this.owner !== workerId || lease.id !== 'batch-1') {
      return Promise.reject(new Error('Lease ownership mismatch'));
    }
    this.complete = true;
    this.owner = null;
    this.completed.push({ sheetRecords: sheets });
    return Promise.resolve({
      batchId: lease.id,
      sheetCount: sheets.length,
      uniqueSheetCount: sheets.length,
      duplicateSheetCount: 0,
    });
  }

  failAssembly(
    lease: BatchLease,
    _workerId: string,
    error: string,
  ): Promise<void> {
    if (lease.id !== 'batch-1') return Promise.reject(new Error('Unexpected lease'));
    this.failures.push({ error });
    this.owner = null;
    this.leaseUntil = 0;
    return Promise.resolve();
  }
}

function hash(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}
