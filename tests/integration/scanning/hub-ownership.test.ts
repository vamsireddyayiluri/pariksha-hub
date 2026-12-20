import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  createLogger,
  demoAuthMiddleware,
  ForbiddenError,
  registerErrorHandler,
} from '@parikshahub/shared';
import {
  canonicalManifestHash,
  type ScanningRepository,
} from '../../../services/scanning-service/src/repository';
import { createScanningRouter } from '../../../services/scanning-service/src/routes';
import { ScanningService } from '../../../services/scanning-service/src/service';
import type {
  BatchProgress,
  BatchRecord,
  BatchListInput,
  ChunkRecord,
  CreateBatchInput,
  ObjectStore,
  ScanningActor,
} from '../../../services/scanning-service/src/types';

const ownHub = 'operator-one';
const otherHub = 'operator-two';
const ownBatchId = '4ca7c74d-fc2d-4c0d-83d2-fb5b2e38b001';

class MemoryScanningRepository implements ScanningRepository {
  readonly batches = new Map<string, BatchRecord>([
    [ownBatchId, batch(ownBatchId, ownHub)],
  ]);
  readonly owners = new Map<string, Set<string>>([[ownHub, new Set([ownHub])]]);
  readonly chunks = new Map<string, ChunkRecord>();

  listBatches(input: BatchListInput): Promise<{ items: []; total: number }> {
    return Promise.resolve({
      items: [],
      total: [...this.batches.values()].filter((item) => !input.hubId || item.hubId === input.hubId).length,
    });
  }

  async createBatch(input: {
    hubId: string;
    batchKey: string;
    manifestHash: string;
    totalChunks: number;
    manifest: CreateBatchInput['chunks'];
    correlationId: string;
  }, now: Date): Promise<BatchRecord> {
    const id = crypto.randomUUID();
    const created = batch(id, input.hubId, input.batchKey, now);
    created.manifest = input.manifest;
    created.manifestHash = input.manifestHash;
    created.totalChunks = input.totalChunks;
    created.correlationId = input.correlationId;
    this.batches.set(id, created);
    return created;
  }

  async findBatch(batchId: string): Promise<BatchRecord> {
    const found = this.batches.get(batchId);
    if (!found) throw new Error('missing batch');
    return found;
  }

  async getProgress(batchId: string): Promise<BatchProgress> {
    const found = await this.findBatch(batchId);
    return { batch: found, uploadedChunks: [], missingChunks: [0], objectChecked: false };
  }

  async getChunk(): Promise<ChunkRecord | null> {
    return null;
  }

  async recordChunk(): Promise<ChunkRecord> {
    throw new Error('not used');
  }

  async requestAssembly(batchId: string): Promise<BatchRecord> {
    const found = await this.findBatch(batchId);
    found.status = 'ASSEMBLING';
    return found;
  }

  async ensureHubAccess(
    hubId: string,
    actor: ScanningActor,
    _now: Date,
  ): Promise<void> {
    if (actor.role === 'ScanOperator' && hubId !== actor.userId) {
      throw new ForbiddenError('other hub');
    }
    this.owners.set(hubId, new Set([...(this.owners.get(hubId) ?? []), actor.userId]));
  }

  async assertBatchAccess(batchId: string, actor: ScanningActor): Promise<BatchRecord> {
    const found = await this.findBatch(batchId);
    if (actor.role !== 'ExamAdmin' && !this.owners.get(found.hubId)?.has(actor.userId)) {
      throw new ForbiddenError('other hub');
    }
    return found;
  }
}

class MemoryObjectStore implements ObjectStore {
  readIfPresent(): Promise<Buffer | null> {
    return Promise.resolve(null);
  }
  put(): Promise<void> {
    return Promise.resolve();
  }
}

function batch(
  id: string,
  hubId: string,
  batchKey = 'exam|district|shift|run',
  now = new Date('2026-12-20T00:00:00Z'),
): BatchRecord {
  return {
    id,
    hubId,
    batchKey,
    manifestHash: null,
    totalChunks: 1,
    status: 'RECEIVING',
    correlationId: 'test',
    manifest: [{ chunkIndex: 0, checksum: 'a'.repeat(64), sizeBytes: 1 }],
    createdAt: now,
    completedAt: null,
  };
}

describe('scanning hub ownership', () => {
  const repository = new MemoryScanningRepository();
  const service = new ScanningService(repository, new MemoryObjectStore(), {
    now: () => new Date('2026-12-20T00:00:00Z'),
  });
  const app = express();
  app.use(express.json());
  app.use(demoAuthMiddleware({ enabled: true }));
  app.use('/scanning', createScanningRouter(service));
  registerErrorHandler(app, createLogger('scanning-test', 'silent'));
  let close: () => Promise<void>;
  let baseUrl = '';

  beforeAll(async () => {
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    close = () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });
  afterAll(async () => close());

  test('requires a principal for list/create/get/upload/complete/resume', async () => {
    for (const [method, path, body] of [
      ['GET', '/scanning/batches', undefined],
      ['GET', `/scanning/batches/${ownBatchId}`, undefined],
      ['POST', '/scanning/batches', {}],
      ['PUT', `/scanning/batches/${ownBatchId}/chunks`, {}],
      ['POST', `/scanning/batches/${ownBatchId}/complete`, {}],
    ] as const) {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      expect(response.status, `${method} ${path}`).toBe(401);
    }
  });

  test('operator can list and inspect only own hub; admin can inspect any', async () => {
    const own = await call('GET', `/scanning/batches/${ownBatchId}`, undefined, 'ScanOperator', ownHub);
    expect(own.status).toBe(200);
    const other = await call('GET', `/scanning/batches/${ownBatchId}`, undefined, 'ScanOperator', otherHub);
    expect(other.status).toBe(403);
    const admin = await call('GET', `/scanning/batches/${ownBatchId}`, undefined, 'ExamAdmin', 'admin');
    expect(admin.status).toBe(200);
    const listOther = await call('GET', '/scanning/batches?hubId=other', undefined, 'ScanOperator', ownHub);
    expect(listOther.status).toBe(403);
  });

  test('operator creates only own hub and admin can create an arbitrary hub', async () => {
    const chunk = {
      chunkIndex: 0,
      checksum: createHash('sha256').update('x').digest('hex'),
      sizeBytes: 1,
    };
    const request = (hubId: string) => ({
      hubId,
      batchKey: crypto.randomUUID(),
      manifestHash: canonicalManifestHash([chunk]),
      chunks: [chunk],
    });
    const rejected = await call('POST', '/scanning/batches', request(otherHub), 'ScanOperator', ownHub);
    expect(rejected.status).toBe(403);
    const own = await call('POST', '/scanning/batches', request(ownHub), 'ScanOperator', ownHub);
    expect(own.status).toBe(200);
    const admin = await call('POST', '/scanning/batches', request('district-hub'), 'ExamAdmin', 'admin');
    expect(admin.status).toBe(200);
  });

  async function call(
    method: string,
    path: string,
    body: unknown,
    role: 'ScanOperator' | 'ExamAdmin',
    userId: string,
  ): Promise<Response> {
    return fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        'x-demo-role': role,
        'x-demo-user-id': userId,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
});
