import { performance } from 'node:perf_hooks';
import { allocateCandidates } from '@parikshahub/allocation-service';
import { describe, expect, test } from 'vitest';

const totalApplicants = positiveInteger(process.env.LOAD_LOCAL_SIZE, 20_000);
const concurrency = positiveInteger(process.env.LOAD_LOCAL_CONCURRENCY, 8);
const seed = positiveInteger(process.env.LOAD_LOCAL_SEED, 20261220);

describe('non-destructive local allocation concurrency load', () => {
  test(`processes ${totalApplicants} applicants at concurrency ${concurrency} (seed ${seed})`, async () => {
    const started = performance.now();
    const latencies: number[] = [];
    let errors = 0;
    let assigned = 0;
    const tasks = Array.from({ length: concurrency }, async (_, worker) => {
      const count = Math.floor(totalApplicants / concurrency) +
        (worker < totalApplicants % concurrency ? 1 : 0);
      const taskStarted = performance.now();
      try {
        const applicants = Array.from({ length: count }, (_, index) => {
          const sequence = worker * Math.ceil(totalApplicants / concurrency) + index;
          return {
            id: `candidate-${String(sequence).padStart(7, '0')}`,
            applicationAt: new Date(Date.UTC(2026, 0, 1) + sequence * 1_000),
            districtPreferences: preferences(sequence),
            requiresGroundFloorSeat: (sequence + seed) % 17 === 0,
          };
        });
        const capacities = [
          {
            centreId: `centre-${worker}-a`,
            districtId: 'district-a',
            shiftId: 'shift-1',
            capacity: count,
            accessibilityCapacity: Math.ceil(count / 8),
          },
          {
            centreId: `centre-${worker}-b`,
            districtId: 'district-b',
            shiftId: 'shift-1',
            capacity: count,
            accessibilityCapacity: Math.ceil(count / 8),
          },
          {
            centreId: `centre-${worker}-c`,
            districtId: 'district-c',
            shiftId: 'shift-1',
            capacity: count,
            accessibilityCapacity: Math.ceil(count / 8),
          },
        ];
        const result = allocateCandidates(applicants, capacities);
        assigned += result.assignments.length;
        expect(result.unassignedApplicantIds).toHaveLength(0);
        expect(result.assignments).toHaveLength(count);
      } catch (error) {
        errors += 1;
        process.stderr.write(`load worker ${worker} failed: ${String(error)}\n`);
      } finally {
        latencies.push(performance.now() - taskStarted);
      }
    });

    await Promise.all(tasks);
    const durationMs = performance.now() - started;
    const sorted = latencies.slice().sort((left, right) => left - right);
    const averageMs = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
    const p95Ms = percentile(sorted, 0.95);
    const errorRate = errors / concurrency;
    const throughput = totalApplicants / (durationMs / 1_000);
    process.stdout.write(`${JSON.stringify({
      command: 'npm run test:load',
      operation: 'local allocation, pure in-memory deterministic fakes',
      size: totalApplicants,
      concurrency,
      seed,
      durationMs: round(durationMs),
      throughputApplicantsPerSecond: round(throughput),
      averageMs: round(averageMs),
      p95Ms: round(p95Ms),
      errorRate,
    })}\n`);

    expect(errors).toBe(0);
    expect(assigned).toBe(totalApplicants);
    expect(errorRate).toBe(0);
  });
});

function preferences(sequence: number): [string, string, string] {
  const options: Array<[string, string, string]> = [
    ['district-a', 'district-b', 'district-c'],
    ['district-b', 'district-c', 'district-a'],
    ['district-c', 'district-a', 'district-b'],
  ];
  return options[sequence % options.length] ?? options[0] as [string, string, string];
}

function percentile(values: readonly number[], quantile: number): number {
  return values[Math.max(0, Math.ceil(values.length * quantile) - 1)] ?? 0;
}

function round(value: number): number {
  return Number(value.toFixed(3));
}

function positiveInteger(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`Expected a positive integer, received ${raw}`);
  }
  return value;
}
