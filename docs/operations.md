# Operations

## Batch 4 local verification

Commands were run from the repository root on 2026-12-20. No destructive
Compose, database, volume, or process operation was used.

| Command | Actual result |
|---|---|
| `npm run test:unit` | 19 files, 69 tests passed |
| `docker compose run --rm tools npm run test:integration` | 7 files, 18 tests passed |
| `npm run test:scenarios` | 4 files, 5 tests passed |
| `docker compose run --rm tools npm run scenario -- 1 --seed 42 --infra` | 1 file, 3 tests passed |
| `npm run scenario -- 1 --seed 42` | 1 file, 4 tests passed |
| `npm run typecheck` | passed for all workspaces |
| `npm run lint -- --quiet` | passed |
| `npm run build` | passed for all workspaces |
| `npm run test:load` | 1 file, 1 test passed |

The Vitest projects are `unit`, `integration`, `scenarios`, `scenario-infra`, and
`load`. Infrastructure tests requiring PostgreSQL or RabbitMQ run through the
Compose `tools` service. The local scenario project excludes infrastructure-only
Scenario 1, so a host `test:scenarios` invocation remains deterministic and
non-destructive.

## Local load/concurrency result

Exact command:

```text
npm run test:load
```

Actual run configuration and output:

```json
{"command":"npm run test:load","operation":"local allocation, pure in-memory deterministic fakes","size":20000,"concurrency":8,"seed":20261220,"durationMs":107.994,"throughputApplicantsPerSecond":185195.474,"averageMs":13.456,"p95Ms":19.375,"errorRate":0}
```

This is a 20,000-applicant, eight-task in-memory allocation test. It exercises
pure service logic and deterministic concurrent fakes; it does not exercise
HTTP, PostgreSQL, RabbitMQ, MinIO, or 9 lakh applicants. The reported average
and p95 are worker-task durations, not API latency. The error rate is zero for
the executed run. It must not be interpreted as production throughput.

Size and concurrency are configurable with `LOAD_LOCAL_SIZE` and
`LOAD_LOCAL_CONCURRENCY`; `LOAD_LOCAL_SEED` controls the seed. For example:

```powershell
$env:LOAD_LOCAL_SIZE=50000
$env:LOAD_LOCAL_CONCURRENCY=12
$env:LOAD_LOCAL_SEED=20261220
npm run load-local
```

## Verification coverage and limitations

- Payment timeout, duplicate callback, late callback, and concurrent request
  idempotency are covered by simulator/unit checks and by the PostgreSQL +
  RabbitMQ infrastructure Scenario 1.
- Allocation population above 100 applicants, deterministic reruns, capacity
  exhaustion, accessibility, and concurrent worker claims are covered with
  unit/fake repositories. This batch did not execute the multi-worker
  PostgreSQL allocation transaction under load.
- Admit-card v1/v2 out-of-order completion, expired lease recovery, and retry
  state are covered with a stateful fake. The exact PostgreSQL transactional
  interleaving and MinIO failure behavior remain deferred.
- Scanning resume, missing chunks, checksum corruption, duplicate batch/chunk
  uploads, hub ownership, worker lease expiry, and duplicate-safe completion
  are covered with stateful fake repositories/stores. MinIO and process-kill
  recovery were not run.
- Scoring duplicate intake, invalid/mismatched data, transient repository
  failure, retry, candidate linkage and one score/outbox event are covered with
  a fake repository. The real consumer and schema/migrations are present; a
  full cross-service RabbitMQ/PostgreSQL fault run remains deferred.
- Candidate, ExamAdmin, ScanOperator, and EvalAdmin role denial is covered.
  PII response shape tests exist separately and were not duplicated.
- No process kill, `docker compose down -v`, reset, drop, volume deletion, or
  other destructive operation was performed.

## Latest local readiness

On 2026-12-20, services on ports `4001` through `4006`, the payment simulator
on `4010`, and the web application on `5173` each returned HTTP 200 from their
readiness/health checks. The Candidate dashboard showed persisted application,
payment, allocation and admit-card state. These checks are local only.
