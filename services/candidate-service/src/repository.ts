import type { EventEnvelope, FeeWaiverApprovedPayload } from '@parikshahub/events';
import type {
  Applicant,
  CandidatePrismaClient,
  Prisma,
} from '@parikshahub/database/candidate';
import {
  ConflictError,
  NotFoundError,
  type ClaimedOutboxEvent,
  type OutboxRelayStore,
} from '@parikshahub/shared';
import type {
  AllocationPopulationApplicant,
  ApplicantListItem,
  ApplicantListFilter,
  ApplicantRecord,
  ApplicationInput,
  ApplicantView,
  UpdateApplicationInput,
} from './types';

export interface CandidateRepository extends OutboxRelayStore {
  create(
    id: string,
    applicantNumber: string,
    input: ApplicationInput,
    now: Date,
  ): Promise<Applicant>;
  findById(id: string): Promise<Applicant>;
  update(id: string, input: UpdateApplicationInput, now: Date): Promise<Applicant>;
  submit(id: string, now: Date): Promise<Applicant>;
  requestWaiver(id: string, reason: string, now: Date): Promise<Applicant>;
  list(filter: ApplicantListFilter): Promise<{ items: ApplicantListItem[]; total: number }>;
  listAllocationPopulation(
    page: number,
    pageSize: number,
  ): Promise<{ items: AllocationPopulationApplicant[]; total: number }>;
  listWaiverRequests(
    filter: ApplicantListFilter,
  ): Promise<{ items: ApplicantListItem[]; total: number }>;
  approveWaiver(
    id: string,
    approvedBy: string,
    note: string | null,
    event: EventEnvelope<FeeWaiverApprovedPayload>,
    now: Date,
  ): Promise<Applicant>;
  rejectWaiver(id: string, reviewedBy: string, reason: string, now: Date): Promise<Applicant>;
}

export class PrismaCandidateRepository implements CandidateRepository {
  constructor(private readonly prisma: CandidatePrismaClient) {}

  async create(
    id: string,
    applicantNumber: string,
    input: ApplicationInput,
    now: Date,
  ): Promise<Applicant> {
    const existing = await this.prisma.applicant.findUnique({ where: { id } });
    if (existing) {
      throw new ConflictError('An application already exists for this candidate');
    }
    try {
      return await this.prisma.applicant.create({
        data: {
          id,
          applicantNumber,
          ...input,
          dateOfBirth: input.dateOfBirth,
          districtPreferences: [...input.districtPreferences],
          applicationAt: now,
          createdAt: now,
          updatedAt: now,
        },
      });
    } catch (error: unknown) {
      if (isKnownDatabaseError(error) && error.code === 'P2002') {
        throw new ConflictError('An application already exists for this candidate');
      }
      throw error;
    }
  }

  async findById(id: string): Promise<Applicant> {
    const applicant = await this.prisma.applicant.findUnique({ where: { id } });
    if (!applicant) {
      throw new NotFoundError('Application not found');
    }
    return applicant;
  }

  async update(id: string, input: UpdateApplicationInput, now: Date): Promise<Applicant> {
    const applicant = await this.findById(id);
    if (applicant.applicationStatus !== 'DRAFT') {
      throw new ConflictError('Submitted applications cannot be changed');
    }
    const data: Prisma.ApplicantUpdateInput = {
      ...input,
      updatedAt: now,
    };
    if (input.districtPreferences) {
      data.districtPreferences = [...input.districtPreferences];
    }
    return this.prisma.applicant.update({ where: { id }, data });
  }

  async submit(id: string, now: Date): Promise<Applicant> {
    const applicant = await this.findById(id);
    if (applicant.applicationStatus === 'SUBMITTED') {
      return applicant;
    }
    if (
      !applicant.fullName ||
      !applicant.examCode ||
      !applicant.category ||
      !applicant.dateOfBirth ||
      !applicant.email ||
      !applicant.phone ||
      !applicant.address ||
      !applicant.homeDistrict
    ) {
      throw new ConflictError('Application is incomplete and cannot be submitted');
    }
    return this.prisma.applicant.update({
      where: { id },
      data: { applicationStatus: 'SUBMITTED', submittedAt: now, updatedAt: now },
    });
  }

  async requestWaiver(id: string, reason: string, now: Date): Promise<Applicant> {
    return this.prisma.$transaction(
      async (tx) => {
        const applicant = await this.lockApplicant(tx, id);
        if (applicant.waiverStatus === 'PENDING') {
          return applicant;
        }
        if (applicant.waiverStatus !== 'NOT_REQUESTED') {
          throw new ConflictError('A final waiver decision has already been made');
        }
        return tx.applicant.update({
          where: { id },
          data: {
            waiverStatus: 'PENDING',
            waiverReason: reason,
            waiverRequestedAt: now,
            updatedAt: now,
          },
        });
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  async list(filter: ApplicantListFilter): Promise<{ items: ApplicantListItem[]; total: number }> {
    return this.listWithWhere(filter, this.listWhere(filter));
  }

  listWaiverRequests(
    filter: ApplicantListFilter,
  ): Promise<{ items: ApplicantListItem[]; total: number }> {
    const where = this.listWhere(filter);
    where.waiverStatus = filter.waiverStatus ?? { not: 'NOT_REQUESTED' };
    return this.listWithWhere(filter, where);
  }

  private async listWithWhere(
    filter: ApplicantListFilter,
    where: Prisma.ApplicantWhereInput,
  ): Promise<{ items: ApplicantListItem[]; total: number }> {
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.applicant.findMany({
        where,
        select: {
          id: true,
          applicantNumber: true,
          fullName: true,
          examCode: true,
          applicationStatus: true,
          homeDistrict: true,
          districtPreferences: true,
          hasAccessibilityNeeds: true,
          requiresGroundFloorSeat: true,
          requiresScribe: true,
          waiverStatus: true,
          waiverReason: true,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      }),
      this.prisma.applicant.count({ where }),
    ]);
    return {
      items: rows.map((row) => ({
        ...row,
        districtPreferences: validatedDistrictPreferences(row.districtPreferences),
      })),
      total,
    };
  }

  async listAllocationPopulation(
    page: number,
    pageSize: number,
  ): Promise<{ items: AllocationPopulationApplicant[]; total: number }> {
    const where = { applicationStatus: 'SUBMITTED' as const };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.applicant.findMany({
        where,
        select: {
          id: true,
          applicationAt: true,
          districtPreferences: true,
          requiresGroundFloorSeat: true,
        },
        orderBy: [{ applicationAt: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.applicant.count({ where }),
    ]);
    return {
      total,
      items: rows.map((row) => {
        const preferences = row.districtPreferences;
        if (
          !Array.isArray(preferences) ||
          preferences.length !== 3 ||
          !preferences.every((value): value is string => typeof value === 'string')
        ) {
          throw new ConflictError('Stored district preferences are invalid');
        }
        return {
          id: row.id,
          applicationAt: row.applicationAt,
          districtPreferences: [preferences[0]!, preferences[1]!, preferences[2]!],
          requiresGroundFloorSeat: row.requiresGroundFloorSeat,
        };
      }),
    };
  }

  async approveWaiver(
    id: string,
    approvedBy: string,
    note: string | null,
    event: EventEnvelope<FeeWaiverApprovedPayload>,
    now: Date,
  ): Promise<Applicant> {
    return this.prisma.$transaction(
      async (tx) => {
        const applicant = await this.lockApplicant(tx, id);
        if (applicant.waiverStatus === 'APPROVED') {
          return applicant;
        }
        if (applicant.waiverStatus !== 'PENDING') {
          throw new ConflictError('Only a pending waiver request can be approved');
        }

        const updated = await tx.applicant.update({
          where: { id },
          data: {
            waiverStatus: 'APPROVED',
            waiverReviewedBy: approvedBy,
            waiverReviewedAt: now,
            waiverReviewNote: note,
            updatedAt: now,
          },
        });
        await tx.feeWaiverApproval.create({
          data: {
            applicantId: id,
            eventId: event.eventId,
            approvedBy,
            approvedAt: now,
          },
        });
        await tx.outboxMessage.create({
          data: {
            eventId: event.eventId,
            type: event.type,
            version: event.version,
            correlationId: event.correlationId,
            causationId: event.causationId,
            occurredAt: now,
            producer: event.producer,
            payload: event.payload,
            createdAt: now,
            availableAt: now,
          },
        });
        return updated;
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  rejectWaiver(id: string, reviewedBy: string, reason: string, now: Date): Promise<Applicant> {
    return this.prisma.$transaction(
      async (tx) => {
        const applicant = await this.lockApplicant(tx, id);
        if (applicant.waiverStatus === 'REJECTED') {
          return applicant;
        }
        if (applicant.waiverStatus !== 'PENDING') {
          throw new ConflictError('Only a pending waiver request can be rejected');
        }
        return tx.applicant.update({
          where: { id },
          data: {
            waiverStatus: 'REJECTED',
            waiverReviewedBy: reviewedBy,
            waiverReviewedAt: now,
            waiverReviewNote: reason,
            updatedAt: now,
          },
        });
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  claimBatch(
    workerId: string,
    now: Date,
    leaseExpiresAt: Date,
    limit: number,
  ): Promise<ClaimedOutboxEvent[]> {
    return this.prisma.$transaction(
      async (tx) =>
        tx.$queryRaw<ClaimedOutboxEvent[]>`
        WITH candidates AS (
          SELECT "id"
          FROM "candidate"."OutboxMessage"
          WHERE "publishedAt" IS NULL
            AND "availableAt" <= ${now}
            AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= ${now})
          ORDER BY "createdAt", "id"
          FOR UPDATE SKIP LOCKED
          LIMIT ${limit}
        )
        UPDATE "candidate"."OutboxMessage" AS outbox
        SET "leaseOwner" = ${workerId},
            "leaseExpiresAt" = ${leaseExpiresAt},
            "attempts" = outbox."attempts" + 1
        FROM candidates
        WHERE outbox."id" = candidates."id"
        RETURNING outbox."id", outbox."eventId", outbox."type", outbox."version",
          outbox."correlationId", outbox."causationId", outbox."occurredAt",
          outbox."producer", outbox."payload", outbox."attempts"
      `,
      { isolationLevel: 'ReadCommitted' },
    );
  }

  async markPublished(id: string, workerId: string, now: Date): Promise<boolean> {
    const result = await this.prisma.outboxMessage.updateMany({
      where: { id, leaseOwner: workerId, publishedAt: null },
      data: {
        publishedAt: now,
        leaseOwner: null,
        leaseExpiresAt: null,
        lastError: null,
      },
    });
    return result.count === 1;
  }

  async releaseForRetry(
    id: string,
    workerId: string,
    retryAt: Date,
    error: string,
  ): Promise<boolean> {
    const result = await this.prisma.outboxMessage.updateMany({
      where: { id, leaseOwner: workerId, publishedAt: null },
      data: {
        availableAt: retryAt,
        leaseOwner: null,
        leaseExpiresAt: null,
        lastError: error,
      },
    });
    return result.count === 1;
  }

  private async lockApplicant(tx: Prisma.TransactionClient, id: string): Promise<Applicant> {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "candidate"."Applicant"
      WHERE "id" = ${id}::uuid
      FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new NotFoundError('Application not found');
    }
    const applicant = await tx.applicant.findUnique({ where: { id } });
    if (!applicant) {
      throw new NotFoundError('Application not found');
    }
    return applicant;
  }

  private listWhere(filter: ApplicantListFilter): Prisma.ApplicantWhereInput {
    return {
      applicationStatus: filter.applicationStatus,
      waiverStatus: filter.waiverStatus,
      homeDistrict: filter.district,
    };
  }
}

export function toApplicantView(applicant: ApplicantRecord): ApplicantView {
  return {
    ...applicant,
    districtPreferences: validatedDistrictPreferences(applicant.districtPreferences),
  };
}

function validatedDistrictPreferences(
  value: unknown,
): readonly [string, string, string] {
  const preferences = value;
  if (
    !Array.isArray(preferences) ||
    preferences.length !== 3 ||
    !preferences.every((value): value is string => typeof value === 'string')
  ) {
    throw new ConflictError('Stored district preferences are invalid');
  }
  return [preferences[0]!, preferences[1]!, preferences[2]!];
}

function isKnownDatabaseError(value: unknown): value is { code: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'code' in value &&
    typeof value.code === 'string'
  );
}
