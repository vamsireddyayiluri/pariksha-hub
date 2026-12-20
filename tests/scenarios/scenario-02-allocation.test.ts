import { SeededRng } from '@parikshahub/shared';
import { describe, expect, it } from 'vitest';
import { allocateCandidates } from '../../services/allocation-service/src/allocator';
import {
  checkAccessibilityAssignments,
  checkInvariant2,
  checkInvariant3,
} from '../../services/allocation-service/src/invariants';

const seed = Number(process.env.SCENARIO_SEED ?? '1');
if (!Number.isSafeInteger(seed) || seed < 0) {
  throw new Error('SCENARIO_SEED must be a non-negative safe integer');
}
const districts = ['district-a', 'district-b', 'district-c'] as const;

function shuffledPreferences(rng: SeededRng): [string, string, string] {
  const shuffled = rng.shuffle(districts);
  const first = shuffled[0];
  const second = shuffled[1];
  const third = shuffled[2];
  if (first === undefined || second === undefined || third === undefined) {
    throw new Error('Expected three district preferences');
  }
  return [first, second, third];
}

describe('Scenario 2 — deterministic allocation', () => {
  it(`allocates a seeded candidate set without overfill (seed ${seed})`, () => {
    process.stdout.write(`Scenario 2 seed: ${seed}\n`);
    const rng = new SeededRng(seed);
    const applicants = Array.from({ length: 120 }, (_, index) => ({
      id: `candidate-${String(index).padStart(4, '0')}`,
      applicationAt: new Date(Date.UTC(2026, 0, 1) + index * 1_000),
      districtPreferences: shuffledPreferences(rng),
      requiresGroundFloorSeat: rng.nextInt(5) === 0,
    }));
    const capacities = districts.map((districtId, index) => ({
      centreId: `centre-${index + 1}`,
      districtId,
      shiftId: 'shift-1',
      capacity: 50,
      accessibilityCapacity: 10,
    }));

    const result = allocateCandidates(applicants, capacities);
    const rerun = allocateCandidates(applicants.slice().reverse(), capacities.slice().reverse());

    expect(result.unassignedApplicantIds).toEqual([]);
    expect(checkInvariant2(capacities, result.assignments)).toMatchObject({ passed: true });
    expect(checkInvariant3(applicants, result.assignments, rerun.assignments)).toMatchObject({
      passed: true,
    });
    expect(checkAccessibilityAssignments(applicants, result.assignments)).toMatchObject({
      passed: true,
    });
  });
});
