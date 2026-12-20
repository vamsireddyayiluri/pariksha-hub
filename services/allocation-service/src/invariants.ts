import type { AllocationApplicant, CentreShiftCapacity, SeatAssignment } from './allocator';

export interface InvariantCheck {
  passed: boolean;
  violations: string[];
}

export function checkInvariant2(
  capacities: readonly CentreShiftCapacity[],
  assignments: readonly SeatAssignment[],
): InvariantCheck {
  const violations: string[] = [];
  const capacityKeys = new Set(
    capacities.map((capacity) => JSON.stringify([capacity.centreId, capacity.shiftId])),
  );
  for (const assignment of assignments) {
    if (!capacityKeys.has(JSON.stringify([assignment.centreId, assignment.shiftId]))) {
      violations.push(
        `assignment for ${assignment.applicantId} references unknown centre/shift ${assignment.centreId}/${assignment.shiftId}`,
      );
    }
  }
  for (const capacity of capacities) {
    const assigned = assignments.filter(
      (assignment) =>
        assignment.centreId === capacity.centreId && assignment.shiftId === capacity.shiftId,
    );
    if (assigned.length > capacity.capacity) {
      violations.push(
        `${capacity.centreId}/${capacity.shiftId} has ${assigned.length} assignments for ${capacity.capacity} seats`,
      );
    }
    const groundFloorCount = assigned.filter((assignment) => assignment.groundFloorSeat).length;
    if (groundFloorCount > capacity.accessibilityCapacity) {
      violations.push(
        `${capacity.centreId}/${capacity.shiftId} has ${groundFloorCount} ground-floor assignments for ${capacity.accessibilityCapacity} seats`,
      );
    }
    if (new Set(assigned.map((assignment) => assignment.seatNumber)).size !== assigned.length) {
      violations.push(`${capacity.centreId}/${capacity.shiftId} has duplicate seat numbers`);
    }
    if (
      assigned.some(
        (assignment) => !Number.isSafeInteger(assignment.seatNumber) || assignment.seatNumber < 1,
      )
    ) {
      violations.push(`${capacity.centreId}/${capacity.shiftId} has an invalid seat number`);
    }
  }
  return { passed: violations.length === 0, violations };
}

export function checkInvariant3(
  applicants: readonly AllocationApplicant[],
  firstAssignments: readonly SeatAssignment[],
  rerunAssignments: readonly SeatAssignment[],
): InvariantCheck {
  const violations: string[] = [];
  const expectedIds = new Set(applicants.map((applicant) => applicant.id));
  const counts = new Map<string, number>();
  for (const assignment of firstAssignments) {
    counts.set(assignment.applicantId, (counts.get(assignment.applicantId) ?? 0) + 1);
  }
  for (const applicantId of expectedIds) {
    if (counts.get(applicantId) !== 1) {
      violations.push(`applicant ${applicantId} has ${counts.get(applicantId) ?? 0} seats`);
    }
  }
  for (const applicantId of counts.keys()) {
    if (!expectedIds.has(applicantId)) {
      violations.push(`unknown applicant ${applicantId} has an assignment`);
    }
  }
  if (stableAssignments(firstAssignments) !== stableAssignments(rerunAssignments)) {
    violations.push('rerunning allocation changed the assignments');
  }
  return { passed: violations.length === 0, violations };
}

export function checkAccessibilityAssignments(
  applicants: readonly AllocationApplicant[],
  assignments: readonly SeatAssignment[],
): InvariantCheck {
  const requiresGroundFloor = new Set(
    applicants.filter((applicant) => applicant.requiresGroundFloorSeat).map((applicant) => applicant.id),
  );
  const violations = assignments
    .filter(
      (assignment) =>
        requiresGroundFloor.has(assignment.applicantId) && !assignment.groundFloorSeat,
    )
    .map((assignment) => `applicant ${assignment.applicantId} was not assigned a ground-floor seat`);
  return { passed: violations.length === 0, violations };
}

function stableAssignments(assignments: readonly SeatAssignment[]): string {
  return assignments
    .slice()
    .sort((left, right) =>
      left.applicantId < right.applicantId ? -1 : left.applicantId > right.applicantId ? 1 : 0,
    )
    .map((assignment) =>
      [
        assignment.applicantId,
        assignment.centreId,
        assignment.districtId,
        assignment.shiftId,
        assignment.seatNumber,
        assignment.preferenceRank,
        assignment.groundFloorSeat,
      ].join('\u0000'),
    )
    .join('\u0001');
}
