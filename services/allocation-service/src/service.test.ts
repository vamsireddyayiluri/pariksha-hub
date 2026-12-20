import { describe, expect, it, vi } from 'vitest';
import type { Clock } from '@parikshahub/shared';
import type { CandidatePopulationClient } from './candidateClient';
import type { AllocationRepository } from './repository';
import { AllocationService } from './service';
import type { AllocationApplicantInput, AllocationRunView } from './types';

const now = new Date('2026-12-20T00:00:00.000Z');
const clock: Clock = { now: () => now };
const run: AllocationRunView = {
  id: 'd6d8a6ef-e8a0-4be0-bad7-c1d9f86e4a10',
  runKey: 'population-run',
  status: 'PENDING',
  inputHash: 'hash',
  requestedAt: now,
  startedAt: null,
  completedAt: null,
  assignedCount: 0,
  unassignedApplicantIds: [],
  lastError: null,
};

function repositoryCapturingInput(
  capture: (applicants: readonly AllocationApplicantInput[]) => void,
): AllocationRepository {
  return {
    createRun: async (input) => {
      capture(input.applicants);
      return run;
    },
    listRuns: async () => ({ items: [], total: 0 }),
    listAssignments: async () => [],
    findApplicantAssignment: async () => {
      throw new Error('Unexpected call');
    },
    findRun: async () => run,
    findResult: async () => {
      throw new Error('Unexpected call');
    },
    claimJob: async () => null,
    persistAllocation: async () => undefined,
    recordJobFailure: async () => undefined,
  };
}

describe('AllocationService application-backed population', () => {
  it('fetches every server page, preserves correlation and forwards the ExamAdmin identity', async () => {
    const applicants = Array.from({ length: 1001 }, (_, index) =>
      populationApplicant(index + 1),
    );
    const getPopulationPage = vi.fn<CandidatePopulationClient['getPopulationPage']>(
      async (page, pageSize) => ({
        page,
        pageSize,
        total: applicants.length,
        items: applicants.slice((page - 1) * pageSize, page * pageSize),
      }),
    );
    let captured: readonly AllocationApplicantInput[] = [];
    const service = new AllocationService(
      repositoryCapturingInput((input) => { captured = input; }),
      clock,
      { getPopulationPage },
    );

    await service.createRunFromApplications(
      {
        runKey: run.runKey,
        capacities: [{
          centreId: '4e9c9b7a-a8ed-4e77-a5e2-8e2d14f6c001',
          districtId: 'district-a',
          shiftId: 'shift-1',
          capacity: 1200,
          accessibilityCapacity: 100,
        }],
      },
      { role: 'ExamAdmin', userId: 'demo-examadmin', correlationId: 'correlation-123' },
    );

    expect(getPopulationPage).toHaveBeenCalledTimes(3);
    expect(getPopulationPage.mock.calls.map(([page, pageSize]) => [page, pageSize]))
      .toEqual([[1, 500], [2, 500], [3, 500]]);
    expect(getPopulationPage.mock.calls[0]?.[2]).toEqual({
      role: 'ExamAdmin',
      userId: 'demo-examadmin',
      correlationId: 'correlation-123',
    });
    expect(captured).toHaveLength(1001);
  });

  it('rejects duplicates instead of creating an under-specified run', async () => {
    const duplicate = populationApplicant(1);
    const client: CandidatePopulationClient = {
      getPopulationPage: async (page, pageSize) => ({
        page,
        pageSize,
        total: 2,
        items: [duplicate, duplicate],
      }),
    };
    const service = new AllocationService(
      repositoryCapturingInput(() => undefined),
      clock,
      client,
    );

    await expect(service.createRunFromApplications(
      { runKey: 'bad-population', capacities: [] },
      { role: 'ExamAdmin', userId: 'admin', correlationId: 'correlation' },
    )).rejects.toThrow('duplicate applicant');
  });
});

function populationApplicant(sequence: number): AllocationApplicantInput {
  return {
    id: `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
    applicationAt: new Date(now.getTime() + sequence),
    districtPreferences: ['district-a', 'district-b', 'district-c'],
    requiresGroundFloorSeat: sequence % 10 === 0,
  };
}
