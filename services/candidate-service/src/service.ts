import {
  FEE_WAIVER_APPROVED_TYPE,
  FEE_WAIVER_APPROVED_VERSION,
  type FeeWaiverApprovedPayload,
  type EventEnvelope,
} from '@parikshahub/events';
import { ConflictError, type Clock } from '@parikshahub/shared';
import type { CandidateRepository } from './repository';
import { toApplicantView } from './repository';
import {
  applicantNumberFor,
  type ApplicantList,
  type ApplicantListFilter,
  type ApplicantView,
  type ApplicationInput,
  type PaymentSummary,
  type UpdateApplicationInput,
} from './types';

export class CandidateService {
  constructor(
    private readonly repository: CandidateRepository,
    private readonly clock: Clock,
  ) {}

  async create(userId: string, input: ApplicationInput): Promise<ApplicantView> {
    this.ensureAccessibilityConsistency(input);
    if (input.dateOfBirth.getTime() >= this.clock.now().getTime()) {
      throw new ConflictError('Date of birth must be in the past');
    }
    const applicant = await this.repository.create(
      userId,
      applicantNumberFor(userId),
      input,
      this.clock.now(),
    );
    return toApplicantView(applicant);
  }

  async getOwn(userId: string): Promise<ApplicantView> {
    return toApplicantView(await this.repository.findById(userId));
  }

  async update(userId: string, input: UpdateApplicationInput): Promise<ApplicantView> {
    const existing = await this.repository.findById(userId);
    if (input.dateOfBirth && input.dateOfBirth.getTime() >= this.clock.now().getTime()) {
      throw new ConflictError('Date of birth must be in the past');
    }
    const merged: Pick<
      ApplicationInput,
      'hasAccessibilityNeeds' | 'requiresGroundFloorSeat' | 'requiresScribe'
    > = {
      hasAccessibilityNeeds: input.hasAccessibilityNeeds ?? existing.hasAccessibilityNeeds,
      requiresGroundFloorSeat: input.requiresGroundFloorSeat ?? existing.requiresGroundFloorSeat,
      requiresScribe: input.requiresScribe ?? existing.requiresScribe,
    };
    this.ensureAccessibilityConsistency(merged);
    return toApplicantView(await this.repository.update(userId, input, this.clock.now()));
  }

  async submit(userId: string): Promise<ApplicantView> {
    return toApplicantView(await this.repository.submit(userId, this.clock.now()));
  }

  async requestWaiver(userId: string, reason: string): Promise<ApplicantView> {
    return toApplicantView(await this.repository.requestWaiver(userId, reason, this.clock.now()));
  }

  async paymentSummary(userId: string): Promise<PaymentSummary> {
    const applicant = await this.repository.findById(userId);
    return {
      applicantId: applicant.id,
      source: 'candidate-service',
      waiverStatus: applicant.waiverStatus,
      paymentRequired: applicant.waiverStatus !== 'APPROVED',
    };
  }

  async summary(userId: string): Promise<{
    application: ApplicantView;
    payment: PaymentSummary;
  }> {
    const application = await this.getOwn(userId);
    return {
      application,
      payment: await this.paymentSummary(userId),
    };
  }

  async listApplicants(filter: ApplicantListFilter): Promise<ApplicantList> {
    return this.repository.list(filter);
  }

  async listWaiverRequests(filter: ApplicantListFilter): Promise<ApplicantList> {
    return this.repository.listWaiverRequests(filter);
  }

  async getApplicantForAdmin(applicantId: string): Promise<ApplicantView> {
    return toApplicantView(await this.repository.findById(applicantId));
  }

  listAllocationPopulation(page: number, pageSize: number) {
    return this.repository.listAllocationPopulation(page, pageSize);
  }

  async approveWaiver(
    applicantId: string,
    approvedBy: string,
    note: string | undefined,
    correlationId: string,
  ): Promise<ApplicantView> {
    const now = this.clock.now();
    const event: EventEnvelope<FeeWaiverApprovedPayload> = {
      eventId: `fee-waiver-approved:${applicantId}`,
      type: FEE_WAIVER_APPROVED_TYPE,
      version: FEE_WAIVER_APPROVED_VERSION,
      producer: 'candidate-service',
      correlationId,
      causationId: null,
      occurredAt: now.toISOString(),
      payload: {
        applicantId,
        approvedBy,
        approvedAt: now.toISOString(),
      },
    };
    return toApplicantView(
      await this.repository.approveWaiver(applicantId, approvedBy, note ?? null, event, now),
    );
  }

  async rejectWaiver(
    applicantId: string,
    reviewedBy: string,
    reason: string,
  ): Promise<ApplicantView> {
    return toApplicantView(
      await this.repository.rejectWaiver(applicantId, reviewedBy, reason, this.clock.now()),
    );
  }

  private ensureAccessibilityConsistency(
    input: Pick<
      ApplicationInput,
      'hasAccessibilityNeeds' | 'requiresGroundFloorSeat' | 'requiresScribe'
    >,
  ): void {
    if (!input.hasAccessibilityNeeds && (input.requiresGroundFloorSeat || input.requiresScribe)) {
      throw new ConflictError(
        'Accessibility accommodations require hasAccessibilityNeeds to be true',
      );
    }
  }
}
