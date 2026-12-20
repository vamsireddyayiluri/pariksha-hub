import { createLogger } from '@parikshahub/shared';
import { describe, expect, test } from 'vitest';
import type {
  AllocationRepository,
  ClaimedAllocationJob,
} from '@parikshahub/allocation-service';
import type { SeatAssignment } from '@parikshahub/allocation-service';
import { AllocationJobProcessor } from './processor';

const now = new Date('2026-12-20T00:00:00.000Z');

describe('AllocationJobProcessor concurrency and exhaustion', () => {
  test('concurrent claims persist one deterministic allocation without overfill', async () => {
    const job: ClaimedAllocationJob = {
      id: 'job-1',
      allocationRunId: 'run-1',
      runKey: 'run-key',
      correlationId: 'correlation',
      attempts: 1,
      applicants: Array.from({ length: 250 }, (_, index) => ({
        id: `candidate-${String(index).padStart(4, '0')}`,
        applicationAt: new Date(now.getTime() + index),
        districtPreferences: ['district-a', 'district-b', 'district-c'] as const,
        requiresGroundFloorSeat: index % 20 === 0,
      })),
      capacities: [
        {
          centreId: 'centre-a',
          districtId: 'district-a',
          shiftId: 'shift-1',
          capacity: 120,
          accessibilityCapacity: 10,
        },
        {
          centreId: 'centre-b',
          districtId: 'district-b',
          shiftId: 'shift-1',
          capacity: 80,
          accessibilityCapacity: 5,
        },
      ],
    };
    const repository = new ConcurrentAllocationRepository(job);
    const processors = Array.from({ length: 12 }, (_, index) =>
      new AllocationJobProcessor({
        repository,
        clock: { now: () => now },
        logger: createLogger(`allocation-test-${index}`, 'silent'),
        workerId: `worker-${index}`,
        leaseMs: 30_000,
        maxAttempts: 3,
      }),
    );

    await Promise.all(processors.map((processor) => processor.processNext()));
    const results = repository.results;

    expect(results).toHaveLength(1);
    expect(results[0]?.unassigned).toHaveLength(50);
    expect(new Set(results[0]?.assignments.map((item) => item.applicantId)).size).toBe(200);
    expect(results[0]?.assignments.filter((item) => item.centreId === 'centre-a')).toHaveLength(120);
    expect(results[0]?.assignments.filter((item) => item.centreId === 'centre-b')).toHaveLength(80);
    expect(results[0]?.assignments.filter((item) => item.groundFloorSeat)).toHaveLength(15);
    expect(repository.failures).toBe(0);
  });
});

class ConcurrentAllocationRepository implements AllocationRepository {
  private claimed = false;
  readonly results: Array<{
    assignments: readonly SeatAssignment[];
    unassigned: readonly string[];
  }> = [];
  failures = 0;

  constructor(private readonly job: ClaimedAllocationJob) {}

  async claimJob(): Promise<ClaimedAllocationJob | null> {
    if (this.claimed) return null;
    this.claimed = true;
    return this.job;
  }

  async persistAllocation(
    job: ClaimedAllocationJob,
    assignments: readonly SeatAssignment[],
    unassignedApplicantIds: readonly string[],
  ): Promise<void> {
    if (job.id !== this.job.id) throw new Error('Unexpected job');
    this.results.push({ assignments: [...assignments], unassigned: [...unassignedApplicantIds] });
  }

  async recordJobFailure(): Promise<void> {
    this.failures += 1;
  }

  listRuns(): Promise<{ items: []; total: number }> {
    return Promise.resolve({ items: [], total: 0 });
  }

  listAssignments(): Promise<[]> {
    return Promise.resolve([]);
  }

  findApplicantAssignment(): never {
    throw new Error('Unexpected call');
  }

  createRun(): never {
    throw new Error('Unexpected call');
  }

  findRun(): never {
    throw new Error('Unexpected call');
  }

  findResult(): never {
    throw new Error('Unexpected call');
  }
}
