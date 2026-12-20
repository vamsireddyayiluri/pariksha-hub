import { createHash } from 'node:crypto';
import { ConflictError, type Clock } from '@parikshahub/shared';
import type { Logger } from 'pino';
import { z } from 'zod';
import type {
  AnswerSheetInput,
  ObjectStore,
  ScanningWorkerRepository,
} from './types';

const sheetRecordSchema = z.object({
  candidateId: z.string().uuid(),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
  dataBase64: z.string().min(1).regex(
    /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/,
  ),
  shiftId: z.string().trim().min(1).max(40).optional(),
  answers: z.record(z.string().regex(/^[1-9]\d*$/), z.string().trim().min(1).nullable()).optional(),
}).strict();

export interface ScanningWorkerOptions {
  leaseMilliseconds: number;
  pollMilliseconds: number;
  maxAttempts: number;
}

export class ScanningWorker {
  private stopped = false;

  constructor(
    private readonly repository: ScanningWorkerRepository,
    private readonly objectStore: ObjectStore,
    private readonly clock: Clock,
    private readonly logger: Logger,
    private readonly workerId: string,
    private readonly options: ScanningWorkerOptions,
  ) {}

  async run(): Promise<void> {
    while (!this.stopped) {
      if (!(await this.processNext())) {
        await sleep(this.options.pollMilliseconds);
      }
    }
  }

  async processNext(): Promise<boolean> {
    const now = this.clock.now();
    const lease = await this.repository.claimBatch(
      this.workerId,
      now,
      new Date(now.getTime() + this.options.leaseMilliseconds),
    );
    if (!lease) return false;
    if (lease.attempt > this.options.maxAttempts) {
      await this.repository.failAssembly(
        lease,
        this.workerId,
        `Scanning batch exceeded ${this.options.maxAttempts} lease attempts`,
        this.clock.now(),
        this.options.maxAttempts,
      );
      return true;
    }
    try {
      const result = await this.processLease(lease.id, lease.totalChunks, lease.batchKey);
      await this.repository.completeAssembly(
        lease,
        result,
        this.workerId,
        this.clock.now(),
      );
      this.logger.info(
        { batchId: lease.id, correlationId: lease.correlationId },
        'scanning batch assembled',
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown assembly error';
      this.logger.error(
        { err: error, batchId: lease.id, correlationId: lease.correlationId },
        'scanning batch assembly failed',
      );
      await this.repository.failAssembly(
        lease,
        this.workerId,
        message,
        this.clock.now(),
        this.options.maxAttempts,
      );
    }
    return true;
  }

  stop(): void {
    this.stopped = true;
  }

  private async processLease(
    batchId: string,
    totalChunks: number,
    batchKey: string,
  ): Promise<AnswerSheetInput[]> {
    const chunks = await this.repository.getChunks(batchId);
    if (chunks.length !== totalChunks) {
      throw new ConflictError(
        `Assembly expected ${totalChunks} chunks but found ${chunks.length}`,
      );
    }
    const buffers: Buffer[] = [];
    for (let expectedIndex = 0; expectedIndex < chunks.length; expectedIndex += 1) {
      const chunk = chunks[expectedIndex];
      if (!chunk || chunk.chunkIndex !== expectedIndex) {
        throw new ConflictError(`Missing chunk at index ${expectedIndex}`);
      }
      const data = await this.objectStore.readIfPresent(chunk.objectKey);
      if (!data) {
        throw new ConflictError(`Chunk ${expectedIndex} object is missing`);
      }
      if (data.length !== chunk.sizeBytes || sha256(data) !== chunk.checksum) {
        throw new ConflictError(`Chunk ${expectedIndex} object is corrupt`);
      }
      buffers.push(data);
    }

    const assembled = Buffer.concat(buffers);
    const lines = assembled.toString('utf8').split('\n').filter((line) => line.trim() !== '');
    const result: AnswerSheetInput[] = [];
    for (const [sequenceIndex, line] of lines.entries()) {
      let decoded: unknown;
      try {
        decoded = JSON.parse(line);
      } catch (error) {
        throw new ConflictError(`Sheet manifest line ${sequenceIndex + 1} is invalid JSON`, error);
      }
      const parsed = sheetRecordSchema.safeParse(decoded);
      if (!parsed.success) {
        throw new ConflictError(
          `Sheet manifest line ${sequenceIndex + 1} is invalid`,
          parsed.error.flatten(),
        );
      }
      const content = Buffer.from(parsed.data.dataBase64, 'base64');
      if (sha256(content) !== parsed.data.contentHash) {
        throw new ConflictError(`Sheet ${sequenceIndex + 1} checksum does not match its image`);
      }
      const objectKey = `answer-sheets/${parsed.data.contentHash}`;
      const existing = await this.objectStore.readIfPresent(objectKey);
      if (!existing) {
        await this.objectStore.put(objectKey, content);
      } else if (sha256(existing) !== parsed.data.contentHash) {
        throw new ConflictError('Content-addressed answer-sheet object is corrupt');
      }
      result.push({
        candidateId: parsed.data.candidateId,
        contentHash: parsed.data.contentHash,
        sequenceIndex,
        objectKey,
        content,
        shiftId: parsed.data.shiftId ?? shiftFromBatchKey(batchKey),
        answers: parsed.data.answers ?? null,
      });
    }

    function shiftFromBatchKey(batchKey: string): string | null {
      const parts = batchKey.split('|');
      return parts.length >= 3 && parts[2]?.trim() ? parts[2].trim().slice(0, 40) : null;
    }
    return result;
  }
}

function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}
