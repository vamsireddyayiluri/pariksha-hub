---
name: testing-and-scenarios
description: Use when writing Vitest unit/integration tests, fast-check property tests, simulator fault-injection switches, the invariant checker, the scenario runner, or k6 load tests for ParikshaHub.
---

# Testing & Scenarios

## Rules
1. Layout: `tests/unit` (pure logic, no I/O), `tests/integration` (real DB/
   broker via Docker Compose), `tests/scenarios` (one file per numbered
   scenario, e.g. `scenario-01-duplicate-payment.test.ts`), `tests/load`
   (k6 scripts). Mirror service names in subfolders.
2. Any test involving randomness, allocation order, or fault injection must
   accept and log a **seed**; the same seed must reproduce the same outcome.
   Never let a test pass only "most of the time."
3. Use **fast-check** for at least the allocation and payment-idempotency
   invariants: generate many random action sequences (concurrent payments,
   random preference lists, random retries/reorderings) and assert the
   invariant holds for every generated case, not a handful of hand-picked
   ones.
4. Simulators (`simulators/*`) expose fault-injection **switches** via
   config or API (e.g. `FAIL_RATE`, `DUPLICATE_CALLBACK`, `LATE_BY_MS`,
   `CORRUPT_PAYLOAD`) — never hard-code a fault into the happy-path code
   path.
5. Build one shared **invariant-checker module** (`packages/shared` or
   `tests/scenarios/invariants.ts`) with one function per numbered invariant,
   each taking a DB/read-model handle and returning pass/fail + details.
   Both Vitest tests and the scenario runner call the same functions — never
   duplicate invariant-checking logic.
6. The scenario runner is one command:
   `npm run scenario -- <n> --seed <s>`. It must: set up state, run the
   scenario's actions (with fault injection), call the relevant invariant
   checks, and print a pass/fail summary with the seed used.
7. k6 scripts live under `tests/load`, are parameterised by target RPS and
   duration via CLI flags/env vars, and are run against the real running
   stack (Docker Compose), not mocks.
8. Record load-test numbers honestly in `docs/operations.md`: the exact
   command run, scale used (e.g. "simulated 50k of 9 lakh lookups"), p50/p95/
   p99 latency, error rate, and where it started to degrade. Never report a
   number that wasn't actually produced by a run.
9. Never claim a scenario "works" without having run its test and its
   scenario-runner step and shown the output.

## Example — correct: seeded property test for the seat invariant
```ts
test('allocation never overfills a centre/shift, for any preference order', () => {
  fc.assert(
    fc.property(fc.integer(), (seed) => {
      const applicants = generateApplicants({ count: 2000, seed });
      const result = allocate(applicants, centres, { rng: seededRng(seed) });
      for (const c of centres) {
        expect(countAssigned(result, c.id)).toBeLessThanOrEqual(c.capacity);
      }
    }),
    { numRuns: 200 }
  );
});
```

## Example — don't: unseeded, hand-picked-only test claiming full coverage
```ts
test('allocation works', () => {
  const result = allocate([applicant1, applicant2], centres); // only 2 fixed inputs, Math.random() inside allocate()
  expect(result.length).toBe(2); // doesn't check capacity, determinism, or accessibility at all
});
```
