import { createHash } from 'node:crypto';
import { ValidationError, type Clock } from '@parikshahub/shared';
import type { CandidatePopulationClient } from './candidateClient';
import type { AllocationRepository } from './repository';
import type {
  AllocationApplicantInput,
  AllocationPopulationRequest,
  AllocationResultView,
  AllocationRunView,
  AllocationRunListInput,
  AssignmentFilter,
  CreateAllocationFromApplicationsInput,
  CreateAllocationInput,
} from './types';

const POPULATION_PAGE_SIZE = 500;

export class AllocationService {
  constructor(
    private readonly repository: AllocationRepository,
    private readonly clock: Clock,
    private readonly candidateClient?: CandidatePopulationClient,
  ) {}

  async createRun(
    input: CreateAllocationInput,
    correlationId: string,
  ): Promise<AllocationRunView> {
    const canonicalInput = {
      runKey: input.runKey,
      applicants: [...input.applicants].sort((left, right) =>
        left.applicationAt.getTime() - right.applicationAt.getTime() ||
        left.id.localeCompare(right.id),
      ),
      capacities: [...input.capacities].sort((left, right) =>
        left.districtId.localeCompare(right.districtId) ||
        left.centreId.localeCompare(right.centreId) ||
        left.shiftId.localeCompare(right.shiftId),
      ),
    };
    const inputHash = createHash('sha256')
      .update(JSON.stringify(canonicalInput))
      .digest('hex');
    return this.repository.createRun(canonicalInput, inputHash, correlationId, this.clock.now());
  }

  async createRunFromApplications(
    input: CreateAllocationFromApplicationsInput,
    request: AllocationPopulationRequest,
  ): Promise<AllocationRunView> {
    if (!this.candidateClient) {
      throw new ValidationError('Candidate population service is not configured');
    }
    const applicants: AllocationApplicantInput[] = [];
    const seen = new Set<string>();
    let page = 1;
    let expectedTotal: number | undefined;
    while (expectedTotal === undefined || applicants.length < expectedTotal) {
      const result = await this.candidateClient.getPopulationPage(
        page,
        POPULATION_PAGE_SIZE,
        request,
      );
      if (
        result.page !== page ||
        result.items.length > result.pageSize ||
        (expectedTotal !== undefined && result.total !== expectedTotal)
      ) {
        throw new ValidationError('Candidate service returned an inconsistent population');
      }
      expectedTotal = result.total;
      for (const applicant of result.items) {
        if (seen.has(applicant.id)) {
          throw new ValidationError('Candidate service returned a duplicate applicant');
        }
        seen.add(applicant.id);
        applicants.push(applicant);
      }
      if (applicants.length > result.total || (result.items.length === 0 && applicants.length < result.total)) {
        throw new ValidationError('Candidate service returned an incomplete population');
      }
      page += 1;
    }
    if (applicants.length === 0) {
      throw new ValidationError('No eligible submitted applicants are available');
    }
    return this.createRun(
      { runKey: input.runKey, capacities: input.capacities, applicants },
      request.correlationId,
    );
  }

  getRun(id: string): Promise<AllocationRunView> {
    return this.repository.findRun(id);
  }

  getResult(id: string): Promise<AllocationResultView> {
    return this.repository.findResult(id);
  }

  listRuns(input: AllocationRunListInput) {
    return this.repository.listRuns(input);
  }

  listAssignments(input: AssignmentFilter) {
    return this.repository.listAssignments(input);
  }

  getOwnAssignment(applicantId: string) {
    return this.repository.findApplicantAssignment(applicantId);
  }
}
