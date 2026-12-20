import { createHash } from 'node:crypto';
import { ConflictError, NotFoundError, type Clock } from '@parikshahub/shared';
import type {
  BatchProgress,
  BatchListInput,
  ChunkRecord,
  CreateBatchInput,
  ObjectStore,
  OperationContext,
  ScanningActor,
  UploadChunkInput,
} from './types';
import { canonicalManifestHash, type ScanningRepository } from './repository';

export class ScanningService {
  constructor(
    private readonly repository: ScanningRepository,
    private readonly objectStore: ObjectStore,
    private readonly clock: Clock,
  ) {}

  async listBatches(input: BatchListInput, actor: ScanningActor) {
    if (actor.role === 'ScanOperator') {
      if (input.hubId) {
        await this.repository.ensureHubAccess(input.hubId, actor, this.clock.now());
        return this.repository.listBatches(input);
      }
      return this.repository.listBatches({ ...input, hubId: actor.userId });
    }
    return this.repository.listBatches(input);
  }

  async createBatch(
    input: CreateBatchInput,
    context: OperationContext,
    actor: ScanningActor,
  ): Promise<BatchProgress> {
    await this.repository.ensureHubAccess(input.hubId, actor, this.clock.now());
    const actualHash = canonicalManifestHash(input.chunks);
    if (input.manifestHash !== actualHash) {
      throw new ConflictError('Manifest hash does not match the declared chunks');
    }
    const batch = await this.repository.createBatch({
      hubId: input.hubId,
      batchKey: input.batchKey,
      manifestHash: input.manifestHash,
      totalChunks: input.chunks.length,
      manifest: input.chunks,
      correlationId: context.correlationId,
    }, this.clock.now());
    return this.getProgress(batch.id, actor);
  }

  async getProgress(batchId: string, actor: ScanningActor): Promise<BatchProgress> {
    await this.repository.assertBatchAccess(batchId, actor);
    const progress = await this.repository.getProgress(batchId);
    for (const chunkIndex of progress.uploadedChunks) {
      const chunk = await this.repository.getChunk(batchId, chunkIndex);
      if (!chunk) {
        throw new NotFoundError(`Uploaded chunk ${chunkIndex} has no metadata`);
      }
      const object = await this.objectStore.readIfPresent(chunk.objectKey);
      if (!object || checksum(object) !== chunk.checksum || object.length !== chunk.sizeBytes) {
        throw new ConflictError(
          `Chunk ${chunkIndex} metadata exists but its object is missing or corrupt`,
          { chunkIndex, objectKey: chunk.objectKey },
        );
      }
    }
    return { ...progress, objectChecked: true };
  }

  async uploadChunk(
    batchId: string,
    input: UploadChunkInput,
    actor: ScanningActor,
  ): Promise<{ chunk: ChunkRecord; progress: BatchProgress; duplicate: boolean }> {
    const batch = await this.repository.assertBatchAccess(batchId, actor);
    const expectedChunk = batch.manifest.find(
      (chunk) => chunk.chunkIndex === input.chunkIndex,
    );
    if (
      !expectedChunk ||
      expectedChunk.checksum !== input.checksum ||
      expectedChunk.sizeBytes !== input.sizeBytes
    ) {
      throw new ConflictError('Uploaded chunk does not match the batch manifest');
    }
    if (input.chunkIndex >= batch.totalChunks) {
      throw new ConflictError('Chunk index is outside the manifest');
    }
    const data = Buffer.from(input.dataBase64, 'base64');
    if (data.length !== input.sizeBytes) {
      throw new ConflictError('Chunk size does not match the declared size');
    }
    if (checksum(data) !== input.checksum) {
      throw new ConflictError('Chunk checksum does not match the uploaded bytes');
    }

    const prior = await this.repository.getChunk(batchId, input.chunkIndex);
    if (prior) {
      if (
        prior.checksum !== input.checksum ||
        prior.sizeBytes !== input.sizeBytes
      ) {
        throw new ConflictError('Chunk index is already associated with different content');
      }
      const existingObject = await this.objectStore.readIfPresent(prior.objectKey);
      if (!existingObject) {
        await this.objectStore.put(prior.objectKey, data);
      } else if (
        existingObject.length !== data.length ||
        checksum(existingObject) !== input.checksum
      ) {
        throw new ConflictError('Existing chunk object is corrupt and will not be overwritten');
      }
      return {
        chunk: prior,
        progress: await this.getProgress(batchId, actor),
        duplicate: true,
      };
    }

    const objectKey =
      `scanning-chunks/${batch.hubId}/${batch.id}/${input.chunkIndex}/${input.checksum}`;
    const existingObject = await this.objectStore.readIfPresent(objectKey);
    if (existingObject) {
      if (
        existingObject.length !== input.sizeBytes ||
        checksum(existingObject) !== input.checksum
      ) {
        throw new ConflictError('Content-addressed chunk object is corrupt');
      }
    } else {
      await this.objectStore.put(objectKey, data);
    }
    const chunk = await this.repository.recordChunk({
      batchId,
      chunkIndex: input.chunkIndex,
      checksum: input.checksum,
      sizeBytes: input.sizeBytes,
      objectKey,
    }, this.clock.now());
    return {
      chunk,
      progress: await this.getProgress(batchId, actor),
      duplicate: false,
    };
  }

  async completeBatch(
    batchId: string,
    context: OperationContext,
    actor: ScanningActor,
  ): Promise<BatchProgress> {
    const progress = await this.getProgress(batchId, actor);
    if (progress.missingChunks.length > 0) {
      throw new ConflictError('Cannot complete a batch with missing chunks', {
        missingChunks: progress.missingChunks,
      });
    }
    await this.repository.requestAssembly(
      batchId,
      context.correlationId,
      this.clock.now(),
      progress.uploadedChunks.length,
    );
    return this.getProgress(batchId, actor);
  }
}

export function checksum(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}
