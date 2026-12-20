import { ValidationError } from '@parikshahub/shared';

export interface AllocationApplicant {
  id: string;
  applicationAt: Date;
  districtPreferences: readonly [string, string, string];
  requiresGroundFloorSeat: boolean;
}

export interface CentreShiftCapacity {
  centreId: string;
  districtId: string;
  shiftId: string;
  capacity: number;
  accessibilityCapacity: number;
}

export interface SeatAssignment {
  applicantId: string;
  centreId: string;
  districtId: string;
  shiftId: string;
  seatNumber: number;
  preferenceRank: 1 | 2 | 3;
  groundFloorSeat: boolean;
}

export interface AllocationResult {
  assignments: SeatAssignment[];
  unassignedApplicantIds: string[];
}

interface SeatInventory extends CentreShiftCapacity {
  usedSeatNumbers: Set<number>;
  accessibilityUsed: number;
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareApplicants(left: AllocationApplicant, right: AllocationApplicant): number {
  return (
    left.applicationAt.getTime() - right.applicationAt.getTime() ||
    compareStrings(left.id, right.id)
  );
}

function validateInput(
  applicants: readonly AllocationApplicant[],
  capacities: readonly CentreShiftCapacity[],
): void {
  const applicantIds = new Set<string>();
  for (const applicant of applicants) {
    if (!applicant.id || applicantIds.has(applicant.id)) {
      throw new ValidationError('Applicant IDs must be non-empty and unique');
    }
    applicantIds.add(applicant.id);
    if (
      Number.isNaN(applicant.applicationAt.getTime()) ||
      applicant.districtPreferences.length !== 3 ||
      new Set(applicant.districtPreferences).size !== 3 ||
      applicant.districtPreferences.some((district) => district.length === 0)
    ) {
      throw new ValidationError('Applicant requires a valid application time and 3 unique preferences');
    }
  }

  const inventoryKeys = new Set<string>();
  for (const capacity of capacities) {
    const key = `${capacity.centreId}\u0000${capacity.shiftId}`;
    if (
      !capacity.centreId ||
      !capacity.districtId ||
      !capacity.shiftId ||
      inventoryKeys.has(key) ||
      !Number.isSafeInteger(capacity.capacity) ||
      !Number.isSafeInteger(capacity.accessibilityCapacity) ||
      capacity.capacity < 0 ||
      capacity.accessibilityCapacity < 0 ||
      capacity.accessibilityCapacity > capacity.capacity
    ) {
      throw new ValidationError('Centre/shift capacity configuration is invalid');
    }
    inventoryKeys.add(key);
  }
}

/**
 * Assigns candidates in preference rounds. Ground-floor seats are reserved
 * for candidates who require them; unused reserved seats are then available
 * to the general allocation pass.
 */
export function allocateCandidates(
  applicants: readonly AllocationApplicant[],
  capacities: readonly CentreShiftCapacity[],
): AllocationResult {
  validateInput(applicants, capacities);

  const sortedCapacities = capacities
    .map((capacity) => ({ ...capacity, usedSeatNumbers: new Set<number>(), accessibilityUsed: 0 }))
    .sort(
      (left, right) =>
        compareStrings(left.districtId, right.districtId) ||
        compareStrings(left.centreId, right.centreId) ||
        compareStrings(left.shiftId, right.shiftId),
    );
  const byDistrict = new Map<string, SeatInventory[]>();
  for (const capacity of sortedCapacities) {
    const districtCapacities = byDistrict.get(capacity.districtId) ?? [];
    districtCapacities.push(capacity);
    byDistrict.set(capacity.districtId, districtCapacities);
  }

  const sortedApplicants = applicants.slice().sort(compareApplicants);
  const assignments: SeatAssignment[] = [];
  const assignedIds = new Set<string>();

  const assignGroup = (group: readonly AllocationApplicant[], requiresAccessibilitySeat: boolean) => {
    for (let preferenceIndex = 0; preferenceIndex < 3; preferenceIndex += 1) {
      for (const applicant of group) {
        if (assignedIds.has(applicant.id)) {
          continue;
        }
        const districtId = applicant.districtPreferences[preferenceIndex];
        if (districtId === undefined) {
          continue;
        }
        const districtCapacities = byDistrict.get(districtId) ?? [];
        for (const capacity of districtCapacities) {
          if (
            requiresAccessibilitySeat &&
            capacity.accessibilityUsed >= capacity.accessibilityCapacity
          ) {
            continue;
          }
          const seatNumber = firstAvailableSeat(capacity, requiresAccessibilitySeat);
          if (seatNumber === null) {
            continue;
          }

          capacity.usedSeatNumbers.add(seatNumber);
          if (seatNumber <= capacity.accessibilityCapacity) {
            capacity.accessibilityUsed += 1;
          }
          assignedIds.add(applicant.id);
          assignments.push({
            applicantId: applicant.id,
            centreId: capacity.centreId,
            districtId: capacity.districtId,
            shiftId: capacity.shiftId,
            seatNumber,
            preferenceRank:
              preferenceIndex === 0 ? 1 : preferenceIndex === 1 ? 2 : 3,
            groundFloorSeat: seatNumber <= capacity.accessibilityCapacity,
          });
          break;
        }
      }
    }
  };

  assignGroup(
    sortedApplicants.filter((applicant) => applicant.requiresGroundFloorSeat),
    true,
  );
  assignGroup(
    sortedApplicants.filter((applicant) => !applicant.requiresGroundFloorSeat),
    false,
  );

  assignments.sort((left, right) => compareStrings(left.applicantId, right.applicantId));
  const unassignedApplicantIds = sortedApplicants
    .filter((applicant) => !assignedIds.has(applicant.id))
    .map((applicant) => applicant.id)
    .sort(compareStrings);

  return { assignments, unassignedApplicantIds };
}

function firstAvailableSeat(
  capacity: SeatInventory,
  requiresAccessibilitySeat: boolean,
): number | null {
  const lastSeat = requiresAccessibilitySeat ? capacity.accessibilityCapacity : capacity.capacity;
  for (let seatNumber = 1; seatNumber <= lastSeat; seatNumber += 1) {
    if (!capacity.usedSeatNumbers.has(seatNumber)) {
      return seatNumber;
    }
  }
  return null;
}
