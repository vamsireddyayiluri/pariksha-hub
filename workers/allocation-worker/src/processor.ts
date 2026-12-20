import { createHash } from 'node:crypto';
import {
  allocateCandidates,
  checkAccessibilityAssignments,
  checkInvariant2,
  type AllocationRepository,
  type ClaimedAllocationJob,
} from '@parikshahub/allocation-service';
import { ConflictError, type Clock, type Logger } from '@parikshahub/shared';

export interface AllocationWorkerOptions {
  repository: AllocationRepository;
  clock: Clock;
  logger: Logger;
  workerId: string;
  leaseMs: number;
  maxAttempts: number;
}

export class AllocationJobProcessor {
  constructor(private readonly options: AllocationWorkerOptions) {}

  async processNext(): Promise<boolean> {
    const job = await this.options.repository.claimJob(
      this.options.workerId,
      this.options.clock.now(),
      this.options.leaseMs,
    );
    if (!job) {
      return false;
    }

    const log = this.options.logger.child({
      correlationId: job.correlationId,
      allocationRunId: job.allocationRunId,
      jobId: job.id,
    });
    if (job.attempts > this.options.maxAttempts) {
      const now = this.options.clock.now();
      await this.options.repository.recordJobFailure(
        job,
        this.options.workerId,
        `Allocation job exceeded ${this.options.maxAttempts} lease attempts`,
        now,
        now,
        this.options.maxAttempts,
      );
      return true;
    }
    try {
      const allocation = allocateCandidates(job.applicants, job.capacities);
      const capacityInvariant = checkInvariant2(job.capacities, allocation.assignments);
      const accessibilityInvariant = checkAccessibilityAssignments(
        job.applicants,
        allocation.assignments,
      );
      if (!capacityInvariant.passed || !accessibilityInvariant.passed) {
        throw new ConflictError('Allocation output failed invariant validation', [
          ...capacityInvariant.violations,
          ...accessibilityInvariant.violations,
        ]);
      }
      await this.options.repository.persistAllocation(
        job,
        allocation.assignments,
        allocation.unassignedApplicantIds,
        this.options.workerId,
        this.options.clock.now(),
      );
      log.info(
        {
          assignedCount: allocation.assignments.length,
          unassignedCount: allocation.unassignedApplicantIds.length,
        },
        'allocation job completed',
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown allocation error';
      log.error({ err: error, attempt: job.attempts }, 'allocation job failed');
      const now = this.options.clock.now();
      await this.options.repository.recordJobFailure(
        job,
        this.options.workerId,
        message.slice(0, 4000),
        now,
        retryAt(job, now, this.options.maxAttempts),
        this.options.maxAttempts,
      );
    }
    return true;
  }

  async run(signal: AbortSignal, idleDelayMs = 250): Promise<void> {
    while (!signal.aborted) {
      if (!(await this.processNext())) {
        await delay(idleDelayMs, signal);
      }
    }
  }
}

function retryAt(job: ClaimedAllocationJob, now: Date, maxAttempts: number): Date {
  const exponent = Math.min(Math.max(job.attempts - 1, 0), maxAttempts);
  const backoffMs = Math.min(60_000, 1_000 * 2 ** exponent);
  const hash = createHash('sha256').update(job.id).digest();
  const jitterMs = backoffMs * (hash[0] ?? 0) / 1_000;
  return new Date(now.getTime() + Math.round(backoffMs + jitterMs));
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
