import type { AllocationPrismaClient } from '@parikshahub/database/allocation';
import type { DemoRole } from '@parikshahub/shared';

export type AllocationStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';

export interface AllocationApplicantInput {
  id: string;
  applicationAt: Date;
  districtPreferences: readonly [string, string, string];
  requiresGroundFloorSeat: boolean;
}

export interface AllocationCapacityInput {
  centreId: string;
  districtId: string;
  shiftId: string;
  capacity: number;
  accessibilityCapacity: number;
}

export interface CreateAllocationInput {
  runKey: string;
  applicants: readonly AllocationApplicantInput[];
  capacities: readonly AllocationCapacityInput[];
}

export interface CreateAllocationFromApplicationsInput {
  runKey: string;
  capacities: readonly AllocationCapacityInput[];
}

export interface AllocationPopulationRequest {
  role: DemoRole;
  userId: string;
  correlationId: string;
}

export interface AllocationRunView {
  id: string;
  runKey: string;
  status: AllocationStatus;
  inputHash: string;
  requestedAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  assignedCount: number;
  unassignedApplicantIds: readonly string[];
  lastError: string | null;
}

export interface AllocationResultView {
  runId: string;
  assignments: readonly {
    applicantId: string;
    centreId: string;
    shiftId: string;
    seatNumber: number;
    preferenceRank: number;
    groundFloorSeat: boolean;
    assignedAt: Date;
  }[];
  unassignedApplicantIds: readonly string[];
}

export interface AllocationRunListInput {
  page: number;
  pageSize: number;
  status?: AllocationStatus;
  runKey?: string;
}

export interface AssignmentFilter {
  allocationRunId?: string;
  centreId?: string;
  shiftId?: string;
}

export interface AssignmentSummary {
  allocationRunId: string;
  centreId: string;
  shiftId: string;
  assignedCount: number;
  accessibilityCount: number;
  seatsCapacity: number | null;
  seatsUsed: number | null;
}

export interface ClaimedAllocationJob {
  id: string;
  allocationRunId: string;
  runKey: string;
  correlationId: string;
  attempts: number;
  applicants: readonly AllocationApplicantInput[];
  capacities: readonly AllocationCapacityInput[];
}

export type { AllocationPrismaClient };

