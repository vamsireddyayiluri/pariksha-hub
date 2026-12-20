import { createHash } from 'node:crypto';
import type { Clock, Logger } from '@parikshahub/shared';
import { MINIO_BUCKETS } from '@parikshahub/config';
import { generateAdmitCardPdf } from './pdf';
import type { AdmitCardWorkerRepository } from './repository';
import type { AdmitCardObjectWriter, AdmitCardQueue, ClaimedAdmitCardJob } from './types';

export interface AdmitCardJobProcessorOptions {
  repository: AdmitCardWorkerRepository;
  objectWriter: AdmitCardObjectWriter;
  clock: Clock;
  logger: Logger;
  workerId: string;
  queue: AdmitCardQueue;
  leaseMs: number;
  maxAttempts: number;
  idleDelayMs: number;
}

export class AdmitCardJobProcessor {
  constructor(private readonly options: AdmitCardJobProcessorOptions) {}

  async processNext(): Promise<boolean> {
    const job = await this.options.repository.claimJob(
      this.options.queue,
      this.options.workerId,
      this.options.clock.now(),
      this.options.leaseMs,
    );
    if (!job) {
      return false;
    }

    const log = this.options.logger.child({
      correlationId: job.correlationId,
      jobId: job.id,
      candidateId: job.candidateId,
      version: job.version,
      queueIntent: job.queueIntent,
    });
    if (job.attempts > this.options.maxAttempts) {
      const now = this.options.clock.now();
      await this.options.repository.failJob(
        job,
        this.options.workerId,
        `Admit-card job exceeded ${this.options.maxAttempts} lease attempts`,
        now,
        now,
        this.options.maxAttempts,
      );
      return true;
    }
    try {
      const pdf = generateAdmitCardPdf({
        candidateId: job.candidateId,
        version: job.version,
        ...job.payload,
      });
      const objectKey = objectKeyFor(job);
      await this.options.objectWriter.upload(
        MINIO_BUCKETS.admitCards,
        objectKey,
        pdf.bytes,
        job.correlationId,
      );
      await this.options.repository.completeJob(
        job,
        {
          objectKey,
          checksum: pdf.checksum,
          verificationToken: pdf.verificationToken,
        },
        this.options.workerId,
        this.options.clock.now(),
      );
      log.info({ objectKey, checksum: pdf.checksum }, 'admit-card job completed');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown admit-card error';
      log.error({ err: error, attempt: job.attempts }, 'admit-card job failed');
      const now = this.options.clock.now();
      await this.options.repository.failJob(
        job,
        this.options.workerId,
        message.slice(0, 4000),
        retryAt(job, now, this.options.maxAttempts),
        now,
        this.options.maxAttempts,
      );
    }
    return true;
  }

  async run(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      if (!(await this.processNext())) {
        await delay(this.options.idleDelayMs, signal);
      }
    }
  }
}

export function objectKeyFor(job: ClaimedAdmitCardJob): string {
  return `${job.candidateId}/v${job.version}/admit-card.pdf`;
}

function retryAt(job: ClaimedAdmitCardJob, now: Date, maxAttempts: number): Date {
  const exponent = Math.min(Math.max(job.attempts - 1, 0), maxAttempts);
  const delayMs = Math.min(60_000, 1_000 * 2 ** exponent);
  const digest = createHash('sha256').update(`${job.id}:${job.attempts}`).digest();
  const jitterMs = Math.floor(delayMs * (digest[0] ?? 0) / 1_000);
  return new Date(now.getTime() + delayMs + jitterMs);
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
