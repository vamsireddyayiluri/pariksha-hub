import { createLogger } from '@parikshahub/shared';
import { describe, expect, test } from 'vitest';
import {
  completedCardStatus,
  type AdmitCardWorkerRepository,
} from './repository';
import { AdmitCardJobProcessor } from './processor';
import type {
  AdmitCardObjectWriter,
  ClaimedAdmitCardJob,
  GeneratedAdmitCard,
} from './types';

const now = new Date('2026-12-20T00:00:00.000Z');
const candidateId = 'b2e9c9b7-a8ed-4e77-a5e2-8e2d14f6c001';
const payload = {
  candidateName: 'Candidate',
  rollNumber: 'PH-0042',
  examName: 'Recruitment Examination',
  examDate: '2026-12-20',
  centreName: 'Centre',
  centreAddress: 'Road',
  shiftLabel: 'Morning',
};

describe('AdmitCardJobProcessor recovery ordering', () => {
  test('handles concurrent v2/v1, expired leases and duplicate retry without stale READY status', async () => {
    const repository = new StatefulAdmitRepository([
      job('v1', 1),
      job('v2', 2),
    ]);
    const uploaded = new Map<string, number>();
    const objectWriter: AdmitCardObjectWriter = {
      upload: async (_bucket, key) => {
        uploaded.set(key, (uploaded.get(key) ?? 0) + 1);
      },
    };
    const processor = (workerId: string) => new AdmitCardJobProcessor({
      repository,
      objectWriter,
      clock: { now: () => now },
      logger: createLogger(workerId, 'silent'),
      workerId,
      queue: 'ALL',
      leaseMs: 10_000,
      maxAttempts: 3,
      idleDelayMs: 0,
    });

    const expired = repository.claimSpecific('v2', 'crashed-worker', now, 10_000);
    expect(expired).toMatchObject({ version: 2 });
    repository.advanceBeyondLease();
    await Promise.all([
      processor('worker-a').processNext(),
      processor('worker-b').processNext(),
    ]);
    await Promise.all([
      processor('worker-c').processNext(),
      processor('worker-d').processNext(),
    ]);

    expect(repository.cards.get(2)?.status).toBe('READY');
    expect(repository.cards.get(1)?.status).toBe('REPLACED');
    expect(repository.completedJobs.size).toBe(2);
    expect([...uploaded.entries()]).toEqual(expect.arrayContaining([
      [`${candidateId}/v1/admit-card.pdf`, 1],
      [`${candidateId}/v2/admit-card.pdf`, 1],
    ]));
  });
});

function job(id: string, version: number): ClaimedAdmitCardJob {
  return {
    id,
    candidateId,
    version,
    queueIntent: version === 2 ? 'URGENT' : 'BULK',
    priority: version,
    correlationId: `correlation-${version}`,
    attempts: 0,
    payload,
  };
}

class StatefulAdmitRepository implements AdmitCardWorkerRepository {
  readonly cards = new Map<number, { status: 'READY' | 'REPLACED' }>();
  readonly completedJobs = new Set<string>();
  private readonly jobs = new Map<string, {
    job: ClaimedAdmitCardJob;
    owner: string | null;
    leaseUntil: number;
    done: boolean;
  }>();

  constructor(jobs: ClaimedAdmitCardJob[]) {
    for (const item of jobs) {
      this.jobs.set(item.id, { job: item, owner: null, leaseUntil: 0, done: false });
    }
  }

  claimSpecific(id: string, workerId: string, at: Date, leaseMs: number): ClaimedAdmitCardJob {
    const state = this.jobs.get(id);
    if (!state) throw new Error(`Missing job ${id}`);
    state.owner = workerId;
    state.leaseUntil = at.getTime() + leaseMs;
    state.job = { ...state.job, attempts: state.job.attempts + 1 };
    return state.job;
  }

  advanceBeyondLease(): void {
    for (const state of this.jobs.values()) {
      state.leaseUntil = 0;
      if (state.owner === 'crashed-worker') state.owner = null;
    }
  }

  async claimJob(
    queue: string,
    workerId: string,
    at: Date,
    leaseMs: number,
  ): Promise<ClaimedAdmitCardJob | null> {
    const state = [...this.jobs.values()]
      .sort((left, right) => left.job.version - right.job.version)
      .find((item) =>
        !item.done &&
        (item.owner === null || item.leaseUntil <= at.getTime()) &&
        (queue === 'ALL' || item.job.queueIntent === queue));
    if (!state) return null;
    state.owner = workerId;
    state.leaseUntil = at.getTime() + leaseMs;
    state.job = { ...state.job, attempts: state.job.attempts + 1 };
    await new Promise((resolve) => setTimeout(resolve, 0));
    return state.job;
  }

  completeJob(
    job: ClaimedAdmitCardJob,
    _generated: GeneratedAdmitCard,
    workerId: string,
  ): Promise<void> {
    const state = this.jobs.get(job.id);
    if (!state || state.owner !== workerId || state.done) return Promise.resolve();
    const maximum = Math.max(...this.cards.keys(), job.version);
    const status = completedCardStatus(job.version, maximum);
    this.cards.set(job.version, { status });
    if (status === 'READY') {
      for (const version of this.cards.keys()) {
        if (version < job.version) this.cards.set(version, { status: 'REPLACED' });
      }
    }
    state.done = true;
    state.owner = null;
    this.completedJobs.add(job.id);
    return Promise.resolve();
  }

  failJob(): Promise<void> {
    return Promise.resolve();
  }
}
