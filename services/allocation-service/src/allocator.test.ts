import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  allocateCandidates,
  type AllocationApplicant,
  type CentreShiftCapacity,
} from './allocator';
import {
  checkAccessibilityAssignments,
  checkInvariant2,
  checkInvariant3,
} from './invariants';

const districts = ['district-a', 'district-b', 'district-c'] as const;
const seed = Number(process.env.PROPERTY_SEED ?? '20261219');
if (!Number.isSafeInteger(seed) || seed < 0) {
  throw new Error('PROPERTY_SEED must be a non-negative safe integer');
}

function applicant(
  id: string,
  applicationAt: string,
  preferences: readonly [string, string, string],
  requiresGroundFloorSeat = false,
): AllocationApplicant {
  return {
    id,
    applicationAt: new Date(applicationAt),
    districtPreferences: preferences,
    requiresGroundFloorSeat,
  };
}

describe('allocateCandidates', () => {
  it('prioritizes required ground-floor seats and applies preference rounds deterministically', () => {
    const applicants = [
      applicant('normal-first', '2026-01-01T00:00:00.000Z', districts),
      applicant('access-later', '2026-02-01T00:00:00.000Z', districts, true),
      applicant('normal-second', '2026-03-01T00:00:00.000Z', districts),
    ];
    const capacities: CentreShiftCapacity[] = [
      {
        centreId: 'centre-a',
        districtId: districts[0],
        shiftId: 'shift-1',
        capacity: 1,
        accessibilityCapacity: 1,
      },
      {
        centreId: 'centre-b',
        districtId: districts[1],
        shiftId: 'shift-1',
        capacity: 2,
        accessibilityCapacity: 0,
      },
    ];

    const result = allocateCandidates(applicants, capacities);

    expect(result.assignments).toEqual([
      {
        applicantId: 'access-later',
        centreId: 'centre-a',
        districtId: districts[0],
        shiftId: 'shift-1',
        seatNumber: 1,
        preferenceRank: 1,
        groundFloorSeat: true,
      },
      {
        applicantId: 'normal-first',
        centreId: 'centre-b',
        districtId: districts[1],
        shiftId: 'shift-1',
        seatNumber: 1,
        preferenceRank: 2,
        groundFloorSeat: false,
      },
      {
        applicantId: 'normal-second',
        centreId: 'centre-b',
        districtId: districts[1],
        shiftId: 'shift-1',
        seatNumber: 2,
        preferenceRank: 2,
        groundFloorSeat: false,
      },
    ]);
    expect(result.unassignedApplicantIds).toEqual([]);
  });

  it('releases unused accessibility seats to the general pass', () => {
    const result = allocateCandidates(
      [applicant('general', '2026-01-01T00:00:00.000Z', districts)],
      [
        {
          centreId: 'centre-a',
          districtId: districts[0],
          shiftId: 'shift-1',
          capacity: 1,
          accessibilityCapacity: 1,
        },
      ],
    );

    expect(result.assignments).toHaveLength(1);
    expect(result.assignments[0]?.seatNumber).toBe(1);
    expect(result.assignments[0]?.groundFloorSeat).toBe(true);
  });

  it('rejects duplicate applicant IDs and invalid capacity pools', () => {
    const duplicate = applicant('same', '2026-01-01T00:00:00.000Z', districts);
    expect(() => allocateCandidates([duplicate, duplicate], [])).toThrow(
      'Applicant IDs must be non-empty and unique',
    );
    expect(() =>
      allocateCandidates([], [
        {
          centreId: 'centre-a',
          districtId: districts[0],
          shiftId: 'shift-1',
          capacity: 1,
          accessibilityCapacity: 2,
        },
      ]),
    ).toThrow('Centre/shift capacity configuration is invalid');
  });

  it(`preserves capacity, accessibility and deterministic rerun invariants (seed ${seed})`, () => {
    process.stdout.write(`Allocation property seed: ${seed}\n`);
    const applicantArbitrary = fc.uniqueArray(
      fc.record({
        numericId: fc.integer({ min: 0, max: 100_000 }),
        applicationOffset: fc.integer({ min: 0, max: 10_000 }),
        preferences: fc
          .tuple(
            fc.constantFrom(...districts),
            fc.constantFrom(...districts),
            fc.constantFrom(...districts),
          )
          .filter(([first, second, third]) => first !== second && first !== third && second !== third),
        requiresGroundFloorSeat: fc.boolean(),
      }),
      { maxLength: 30, selector: (candidate) => candidate.numericId },
    );
    const inputArbitrary = fc.record({
      applicants: applicantArbitrary,
      capacities: fc.array(
        fc.record({
          districtId: fc.constantFrom(...districts),
          seatLimits: fc
            .integer({ min: 8, max: 20 })
            .chain((capacity) =>
              fc.integer({ min: 4, max: capacity }).map((accessibilityCapacity) => ({
                capacity,
                accessibilityCapacity,
              })),
            ),
        }),
      { minLength: 3, maxLength: 3 },
      ),
    }).filter(
      ({ applicants: generated, capacities: generatedCapacities }) =>
      generatedCapacities.reduce((total, capacity) => total + capacity.seatLimits.capacity, 0) >=
        generated.length &&
      generatedCapacities.reduce(
        (total, capacity) => total + capacity.seatLimits.accessibilityCapacity,
        0,
      ) >= generated.filter((candidate) => candidate.requiresGroundFloorSeat).length,
    );

    fc.assert(
      fc.property(inputArbitrary, ({ applicants: generated, capacities: generatedCapacities }) => {
        const candidates = generated.map((candidate) => ({
          id: `candidate-${candidate.numericId}`,
          applicationAt: new Date(candidate.applicationOffset),
          districtPreferences: candidate.preferences,
          requiresGroundFloorSeat: candidate.requiresGroundFloorSeat,
        }));
        const capacities = generatedCapacities.map(({ districtId, seatLimits }, index) => ({
          centreId: `centre-${index}`,
          districtId,
          shiftId: 'shift-1',
          ...seatLimits,
        }));

        const result = allocateCandidates(candidates, capacities);
        const rerun = allocateCandidates(candidates.slice().reverse(), capacities.slice().reverse());

        expect(result).toEqual(rerun);
        expect(checkInvariant2(capacities, result.assignments).passed).toBe(true);
        expect(checkAccessibilityAssignments(candidates, result.assignments).passed).toBe(true);
        expect(
          result.assignments.every((assignment) => {
            const candidate = candidates.find((item) => item.id === assignment.applicantId);
            return candidate?.districtPreferences[assignment.preferenceRank - 1] ===
              assignment.districtId;
          }),
        ).toBe(true);
        expect(
          checkInvariant3(candidates, result.assignments, rerun.assignments).passed,
        ).toBe(true);
      }),
      { seed, numRuns: 100 },
    );
  });
});
