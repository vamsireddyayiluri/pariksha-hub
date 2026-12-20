import { ConflictError, NotFoundError } from '@parikshahub/shared';
import type { AllocationPrismaClient } from '@parikshahub/database/allocation';
import type { SeatAssignment } from './allocator';
import type {
  AllocationApplicantInput,
  AllocationCapacityInput,
  AllocationRunListInput,
  AssignmentFilter,
  AssignmentSummary,
  AllocationResultView,
  AllocationRunView,
  ClaimedAllocationJob,
  CreateAllocationInput,
} from './types';

interface RunRow {
  id: string;
  runKey: string;
  status: string;
  inputHash: string;
  requestedAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  assignedCount: number;
  unassignedApplicantIds: unknown;
  lastError: string | null;
}

interface ClaimedJobRow {
  id: string;
  allocationRunId: string;
  runKey: string;
  correlationId: string;
  attempts: number;
  applicantInput: unknown;
  capacityInput: unknown;
}

export interface AllocationRepository {
  listRuns(input: AllocationRunListInput): Promise<{ items: AllocationRunView[]; total: number }>;
  listAssignments(input: AssignmentFilter): Promise<AssignmentSummary[]>;
  findApplicantAssignment(applicantId: string): Promise<AllocationResultView['assignments'][number]>;
  createRun(
    input: CreateAllocationInput,
    inputHash: string,
    correlationId: string,
    now: Date,
  ): Promise<AllocationRunView>;
  findRun(id: string): Promise<AllocationRunView>;
  findResult(id: string): Promise<AllocationResultView>;
  claimJob(workerId: string, now: Date, leaseMs: number): Promise<ClaimedAllocationJob | null>;
  persistAllocation(
    job: ClaimedAllocationJob,
    assignments: readonly SeatAssignment[],
    unassignedApplicantIds: readonly string[],
    workerId: string,
    now: Date,
  ): Promise<void>;
  recordJobFailure(
    job: ClaimedAllocationJob,
    workerId: string,
    message: string,
    now: Date,
    retryAt: Date,
    maxAttempts: number,
  ): Promise<void>;
}

export class PrismaAllocationRepository implements AllocationRepository {
  constructor(private readonly prisma: AllocationPrismaClient) {}

  async listRuns(
    input: AllocationRunListInput,
  ): Promise<{ items: AllocationRunView[]; total: number }> {
    const where = {
      status: input.status,
      ...(input.runKey ? { runKey: { contains: input.runKey, mode: 'insensitive' as const } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.allocationRun.findMany({
        where,
        orderBy: { requestedAt: 'desc' },
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
      }),
      this.prisma.allocationRun.count({ where }),
    ]);
    return { items: rows.map(toRunView), total };
  }

  async listAssignments(input: AssignmentFilter): Promise<AssignmentSummary[]> {
    return this.prisma.$queryRaw<AssignmentSummary[]>`
      SELECT assignment."allocationRunId",
             assignment."centreId",
             assignment."shiftId",
             COUNT(*)::int AS "assignedCount",
             COUNT(*) FILTER (WHERE assignment."groundFloorSeat")::int AS "accessibilityCount",
             capacity."seatsCapacity",
             capacity."seatsUsed"
      FROM "allocation"."SeatAssignment" assignment
      LEFT JOIN "allocation"."CentreShiftCapacity" capacity
        ON capacity."centreId" = assignment."centreId"
       AND capacity."shiftId" = assignment."shiftId"
      WHERE (${input.allocationRunId ?? null}::uuid IS NULL
             OR assignment."allocationRunId" = ${input.allocationRunId ?? null}::uuid)
        AND (${input.centreId ?? null}::uuid IS NULL
             OR assignment."centreId" = ${input.centreId ?? null}::uuid)
        AND (${input.shiftId ?? null}::text IS NULL
             OR assignment."shiftId" = ${input.shiftId ?? null})
      GROUP BY assignment."allocationRunId", assignment."centreId", assignment."shiftId",
               capacity."seatsCapacity", capacity."seatsUsed"
      ORDER BY assignment."allocationRunId", assignment."centreId", assignment."shiftId"
    `;
  }

  async findApplicantAssignment(
    applicantId: string,
  ): Promise<AllocationResultView['assignments'][number]> {
    const rows = await this.prisma.$queryRaw<AllocationResultView['assignments'][number][]>`
      SELECT "applicantId", "centreId", "shiftId", "seatNumber", "preferenceRank",
             "groundFloorSeat", "assignedAt"
      FROM "allocation"."SeatAssignment"
      WHERE "applicantId" = ${applicantId}::uuid
      ORDER BY "assignedAt" DESC
      LIMIT 1
    `;
    if (!rows[0]) throw new NotFoundError('Allocation assignment not found');
    return rows[0];
  }

  async createRun(
    input: CreateAllocationInput,
    inputHash: string,
    correlationId: string,
    now: Date,
  ): Promise<AllocationRunView> {
    return this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.$queryRaw<RunRow[]>`
          SELECT "id", "runKey", "status", "inputHash", "requestedAt", "startedAt",
                 "completedAt", "assignedCount", "unassignedApplicantIds", "lastError"
          FROM "allocation"."AllocationRun"
          WHERE "inputHash" = ${inputHash} OR "runKey" = ${input.runKey}
          ORDER BY CASE WHEN "inputHash" = ${inputHash} THEN 0 ELSE 1 END, "requestedAt"
          LIMIT 1
        `;
        if (existing[0]) {
          if (
            existing[0].inputHash !== inputHash
          ) {
            throw new ConflictError('Allocation run key was already used with different input');
          }
          return toRunView(existing[0]);
        }

        const inserted = await tx.$queryRaw<RunRow[]>`
          INSERT INTO "allocation"."AllocationRun" (
            "id", "runKey", "status", "correlationId", "applicantInput", "capacityInput",
            "assignedCount", "unassignedApplicantIds", "inputHash", "requestedAt"
          ) VALUES (
            gen_random_uuid(), ${input.runKey}, 'PENDING', ${correlationId},
            ${JSON.stringify(input.applicants)}::jsonb, ${JSON.stringify(input.capacities)}::jsonb,
            0, '[]'::jsonb, ${inputHash}, ${now}
          )
          ON CONFLICT ("inputHash") DO NOTHING
          RETURNING "id", "runKey", "status", "inputHash", "requestedAt", "startedAt",
                    "completedAt", "assignedCount", "unassignedApplicantIds", "lastError"
        `;
        const row = inserted[0];
        if (!row) {
          const raced = await tx.$queryRaw<RunRow[]>`
            SELECT "id", "runKey", "status", "inputHash", "requestedAt", "startedAt",
                   "completedAt", "assignedCount", "unassignedApplicantIds", "lastError"
            FROM "allocation"."AllocationRun"
            WHERE "inputHash" = ${inputHash}
          `;
          if (!raced[0] || raced[0].inputHash !== inputHash) {
            throw new ConflictError('Allocation run key was concurrently created with different input');
          }
          return toRunView(raced[0]);
        }
        await tx.$executeRaw`
          INSERT INTO "allocation"."AllocationJob" (
            "id", "allocationRunId", "status", "attempts", "availableAt", "createdAt", "updatedAt"
          ) VALUES (
            gen_random_uuid(), ${row.id}::uuid, 'QUEUED', 0, ${now}, ${now}, ${now}
          )
          ON CONFLICT ("allocationRunId") DO NOTHING
        `;
        return toRunView(row);
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  async findRun(id: string): Promise<AllocationRunView> {
    const rows = await this.prisma.$queryRaw<RunRow[]>`
      SELECT "id", "runKey", "status", "inputHash", "requestedAt", "startedAt",
             "completedAt", "assignedCount", "unassignedApplicantIds", "lastError"
      FROM "allocation"."AllocationRun"
      WHERE "id" = ${id}::uuid
    `;
    if (!rows[0]) {
      throw new NotFoundError('Allocation run not found');
    }
    return toRunView(rows[0]);
  }

  async findResult(id: string): Promise<AllocationResultView> {
    const run = await this.findRun(id);
    if (run.status !== 'COMPLETED') {
      throw new ConflictError('Allocation result is not available yet');
    }
    const assignments = await this.prisma.$queryRaw<
      AllocationResultView['assignments'][number][]
    >`
      SELECT "applicantId", "centreId", "shiftId", "seatNumber", "preferenceRank",
             "groundFloorSeat", "assignedAt"
      FROM "allocation"."SeatAssignment"
      WHERE "allocationRunId" = ${id}::uuid
      ORDER BY "applicantId"
    `;
    return {
      runId: run.id,
      assignments,
      unassignedApplicantIds: run.unassignedApplicantIds,
    };
  }

  async claimJob(
    workerId: string,
    now: Date,
    leaseMs: number,
  ): Promise<ClaimedAllocationJob | null> {
    const leaseExpiresAt = new Date(now.getTime() + leaseMs);
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<ClaimedJobRow[]>`
        WITH candidate AS (
          SELECT job."id"
          FROM "allocation"."AllocationJob" job
          WHERE job."status" IN ('QUEUED', 'RUNNING')
            AND job."availableAt" <= ${now}
            AND (job."leaseExpiresAt" IS NULL OR job."leaseExpiresAt" <= ${now})
          ORDER BY job."availableAt", job."createdAt", job."id"
          FOR UPDATE SKIP LOCKED
          LIMIT 1
        ),
        claimed AS (
          UPDATE "allocation"."AllocationJob" job
          SET "status" = 'RUNNING',
              "leaseOwner" = ${workerId},
              "leaseExpiresAt" = ${leaseExpiresAt},
              "attempts" = job."attempts" + 1,
              "updatedAt" = ${now}
          FROM candidate
          WHERE job."id" = candidate."id"
          RETURNING job."id", job."allocationRunId", job."attempts"
        )
        SELECT claimed."id", claimed."allocationRunId", claimed."attempts",
               run."runKey", run."correlationId", run."applicantInput", run."capacityInput"
        FROM claimed
        JOIN "allocation"."AllocationRun" run ON run."id" = claimed."allocationRunId"
      `;
      const row = rows[0];
      if (!row) {
        return null;
      }
      const started = await tx.$executeRaw`
        UPDATE "allocation"."AllocationRun"
        SET "status" = 'RUNNING', "startedAt" = COALESCE("startedAt", ${now}), "lastError" = NULL
        WHERE "id" = ${row.allocationRunId}::uuid AND "status" <> 'COMPLETED'
      `;
      if (started !== 1) {
        await tx.$executeRaw`
          UPDATE "allocation"."AllocationJob"
          SET "status" = 'COMPLETED', "leaseOwner" = NULL, "leaseExpiresAt" = NULL,
              "updatedAt" = ${now}
          WHERE "id" = ${row.id}::uuid
        `;
        return null;
      }
      return {
        id: row.id,
        allocationRunId: row.allocationRunId,
        runKey: row.runKey,
        correlationId: row.correlationId,
        attempts: row.attempts,
        applicants: parseApplicants(row.applicantInput),
        capacities: parseCapacities(row.capacityInput),
      };
    }, { isolationLevel: 'ReadCommitted' });
  }

  async persistAllocation(
    job: ClaimedAllocationJob,
    assignments: readonly SeatAssignment[],
    unassignedApplicantIds: readonly string[],
    workerId: string,
    now: Date,
  ): Promise<void> {
    await this.prisma.$transaction(
      async (tx) => {
        const owned = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT job."id"
          FROM "allocation"."AllocationJob" job
          JOIN "allocation"."AllocationRun" run ON run."id" = job."allocationRunId"
          WHERE job."id" = ${job.id}::uuid
            AND job."leaseOwner" = ${workerId}
            AND job."status" = 'RUNNING'
            AND run."status" = 'RUNNING'
          FOR UPDATE OF job, run
        `;
        if (!owned[0]) {
          const completed = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "allocation"."AllocationRun"
            WHERE "id" = ${job.allocationRunId}::uuid AND "status" = 'COMPLETED'
          `;
          if (completed[0]) {
            return;
          }
          throw new ConflictError('Allocation job lease is no longer owned by this worker');
        }

        for (const capacity of [...job.capacities].sort(compareCapacity)) {
          await tx.$executeRaw`
            INSERT INTO "allocation"."CentreShiftCapacity" (
              "id", "centreId", "shiftId", "seatsCapacity", "seatsUsed",
              "accessibilityCapacity", "accessibilityUsed", "updatedAt"
            ) VALUES (
              gen_random_uuid(), ${capacity.centreId}::uuid, ${capacity.shiftId},
              ${capacity.capacity}, 0, ${capacity.accessibilityCapacity}, 0, ${now}
            )
            ON CONFLICT ("centreId", "shiftId") DO NOTHING
          `;
          const locked = await tx.$queryRaw<
            Array<{ seatsCapacity: number; accessibilityCapacity: number }>
          >`
            SELECT "seatsCapacity", "accessibilityCapacity"
            FROM "allocation"."CentreShiftCapacity"
            WHERE "centreId" = ${capacity.centreId}::uuid AND "shiftId" = ${capacity.shiftId}
            FOR UPDATE
          `;
          const current = locked[0];
          if (
            !current ||
            current.seatsCapacity !== capacity.capacity ||
            current.accessibilityCapacity !== capacity.accessibilityCapacity
          ) {
            throw new ConflictError('Centre/shift capacity changed after the allocation run was queued');
          }
        }

        const counts = new Map<string, { seatCount: number; accessibilityCount: number }>();
        for (const assignment of assignments) {
          const key = `${assignment.centreId}\u0000${assignment.shiftId}`;
          const count = counts.get(key) ?? { seatCount: 0, accessibilityCount: 0 };
          count.seatCount += 1;
          if (assignment.groundFloorSeat) {
            count.accessibilityCount += 1;
          }
          counts.set(key, count);
        }

        for (const capacity of [...job.capacities].sort(compareCapacity)) {
          const count = counts.get(`${capacity.centreId}\u0000${capacity.shiftId}`) ?? {
            seatCount: 0,
            accessibilityCount: 0,
          };
          if (count.seatCount === 0) {
            continue;
          }
          const changed = await tx.$executeRaw`
            UPDATE "allocation"."CentreShiftCapacity"
            SET "seatsUsed" = "seatsUsed" + ${count.seatCount},
                "accessibilityUsed" = "accessibilityUsed" + ${count.accessibilityCount},
                "updatedAt" = ${now}
            WHERE "centreId" = ${capacity.centreId}::uuid
              AND "shiftId" = ${capacity.shiftId}
              AND "seatsUsed" + ${count.seatCount} <= "seatsCapacity"
              AND "accessibilityUsed" + ${count.accessibilityCount} <= "accessibilityCapacity"
          `;
          if (changed !== 1) {
            throw new ConflictError('Centre/shift capacity was exhausted during allocation');
          }
        }

        if (assignments.length > 0) {
          for (const assignment of assignments) {
            await tx.$executeRaw`
              INSERT INTO "allocation"."SeatAssignment" (
                "id", "applicantId", "allocationRunId", "centreId", "shiftId",
                "seatNumber", "preferenceRank", "groundFloorSeat", "assignedAt"
              ) VALUES (
                gen_random_uuid(), ${assignment.applicantId}::uuid,
                ${job.allocationRunId}::uuid, ${assignment.centreId}::uuid,
                ${assignment.shiftId}, ${assignment.seatNumber}, ${assignment.preferenceRank},
                ${assignment.groundFloorSeat}, ${now}
              )
            `;
          }
        }

        const payload = {
          allocationRunId: job.allocationRunId,
          runKey: job.runKey,
          assignedCount: assignments.length,
          unassignedCount: unassignedApplicantIds.length,
        };
        const eventId = `allocation-completed:${job.allocationRunId}`;
        await tx.outboxMessage.createMany({
          data: {
            eventId,
            type: 'allocation.completed',
            version: 1,
            correlationId: job.correlationId,
            causationId: job.id,
            occurredAt: now,
            producer: 'allocation-worker',
            payload,
            createdAt: now,
            availableAt: now,
          },
          skipDuplicates: true,
        });

        await tx.$executeRaw`
          UPDATE "allocation"."AllocationRun"
          SET "status" = 'COMPLETED',
              "assignedCount" = ${assignments.length},
              "unassignedApplicantIds" = ${JSON.stringify(unassignedApplicantIds)}::jsonb,
              "completedAt" = ${now},
              "lastError" = NULL
          WHERE "id" = ${job.allocationRunId}::uuid
        `;
        await tx.$executeRaw`
          UPDATE "allocation"."AllocationJob"
          SET "status" = 'COMPLETED', "leaseOwner" = NULL, "leaseExpiresAt" = NULL,
              "lastError" = NULL, "updatedAt" = ${now}
          WHERE "id" = ${job.id}::uuid AND "leaseOwner" = ${workerId}
        `;
      },
      { isolationLevel: 'Serializable' },
    );
  }

  async recordJobFailure(
    job: ClaimedAllocationJob,
    workerId: string,
    message: string,
    now: Date,
    retryAt: Date,
    maxAttempts: number,
  ): Promise<void> {
    const terminal = job.attempts >= maxAttempts;
    await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`
          UPDATE "allocation"."AllocationJob"
          SET "status" = ${terminal ? 'DEAD' : 'QUEUED'},
              "availableAt" = ${terminal ? now : retryAt},
              "leaseOwner" = NULL,
              "leaseExpiresAt" = NULL,
              "lastError" = ${message},
              "updatedAt" = ${now}
          WHERE "id" = ${job.id}::uuid AND "leaseOwner" = ${workerId}
        `;
        if (terminal) {
          await tx.$executeRaw`
            UPDATE "allocation"."AllocationRun"
            SET "status" = 'FAILED', "completedAt" = ${now}, "lastError" = ${message}
            WHERE "id" = ${job.allocationRunId}::uuid
          `;
        }
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }
}

function toRunView(row: RunRow): AllocationRunView {
  const status = row.status;
  if (
    status !== 'PENDING' &&
    status !== 'RUNNING' &&
    status !== 'COMPLETED' &&
    status !== 'FAILED'
  ) {
    throw new ConflictError('Allocation run contains an unsupported status');
  }
  if (!Array.isArray(row.unassignedApplicantIds) || !row.unassignedApplicantIds.every(isString)) {
    throw new ConflictError('Allocation run contains invalid unassigned applicants');
  }
  return {
    id: row.id,
    runKey: row.runKey,
    status,
    inputHash: row.inputHash,
    requestedAt: row.requestedAt,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    assignedCount: row.assignedCount,
    unassignedApplicantIds: row.unassignedApplicantIds,
    lastError: row.lastError,
  };
}

function parseApplicants(value: unknown): readonly AllocationApplicantInput[] {
  if (!Array.isArray(value)) {
    throw new ConflictError('Allocation run applicant input is invalid');
  }
  return value.map((item) => {
    if (
      !isRecord(item) ||
      !isString(item.id) ||
      !isString(item.applicationAt) ||
      !Array.isArray(item.districtPreferences) ||
      item.districtPreferences.length !== 3 ||
      !item.districtPreferences.every(isString) ||
      typeof item.requiresGroundFloorSeat !== 'boolean'
    ) {
      throw new ConflictError('Allocation run applicant input is invalid');
    }
    const applicationAt = new Date(item.applicationAt);
    if (Number.isNaN(applicationAt.getTime())) {
      throw new ConflictError('Allocation run applicant application time is invalid');
    }
    return {
      id: item.id,
      applicationAt,
      districtPreferences: [
        item.districtPreferences[0]!,
        item.districtPreferences[1]!,
        item.districtPreferences[2]!,
      ],
      requiresGroundFloorSeat: item.requiresGroundFloorSeat,
    };
  });
}

function parseCapacities(value: unknown): readonly AllocationCapacityInput[] {
  if (!Array.isArray(value)) {
    throw new ConflictError('Allocation run capacity input is invalid');
  }
  return value.map((item) => {
    if (
      !isRecord(item) ||
      !isString(item.centreId) ||
      !isString(item.districtId) ||
      !isString(item.shiftId) ||
      typeof item.capacity !== 'number' ||
      typeof item.accessibilityCapacity !== 'number'
    ) {
      throw new ConflictError('Allocation run capacity input is invalid');
    }
    return {
      centreId: item.centreId,
      districtId: item.districtId,
      shiftId: item.shiftId,
      capacity: item.capacity,
      accessibilityCapacity: item.accessibilityCapacity,
    };
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function compareCapacity(
  left: AllocationCapacityInput,
  right: AllocationCapacityInput,
): number {
  return (
    left.centreId.localeCompare(right.centreId) || left.shiftId.localeCompare(right.shiftId)
  );
}
