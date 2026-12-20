# Deferred Infrastructure Tests

These tests require real services. Batch 4 completed deterministic fake-state
coverage for the same worker/recovery paths, and ran the available RabbitMQ and
PostgreSQL checks through the non-destructive Compose `tools` service. The
remaining limitations below are not claimed as passing.

## Existing tests

| Test | Required infrastructure | Status |
|---|---|---|
| `tests/integration/payments/fee-idempotency.test.ts` | PostgreSQL with the payment schema migrated | Passed in batch 4 |
| `tests/scenarios/scenario-01-payment.test.ts` | PostgreSQL and RabbitMQ | Passed in batch 4 |
| `tests/integration/queue/retry-dlq.test.ts` | RabbitMQ | Passed in batch 4 |
| `tests/integration/queue/shared-queue.test.ts` | RabbitMQ | Passed in batch 4 |
| `tests/integration/queue/urgent-vs-bulk.test.ts` | RabbitMQ | Passed in batch 4 |
| `tests/integration/auth/role-denial.test.ts` | None | Passed in batch 4 |
| `tests/integration/scanning/hub-ownership.test.ts` | None (stateful in-memory repository) | Passed in batch 4 |
| `tests/integration/scoring/sheet-intake.test.ts` | None (stateful fake repository) | Passed in batch 4 |

## Still to add and run

- Real PostgreSQL concurrent allocation capacity transactions across multiple
  workers; fake-state concurrency, population pagination, deterministic rerun,
  exhaustion, and accessibility tests passed in batch 4.
- Exact PostgreSQL admit-card v1/v2 interleaving plus MinIO upload failure
  behavior. Stateful lease/retry and out-of-order unit tests passed; no process
  kill was required or attempted.
- MinIO-backed resumable chunk upload and exact PostgreSQL sheet/batch
  deduplication. Fake object-store/repository resume, checksum, missing chunk,
  ownership, lease expiry, and duplicate tests passed.
- PostgreSQL scoring inbox uniqueness and revised-key/rescoring transactions.
  Fake duplicate, mismatch, transient failure, retry, and single-score checks
  passed.
- Full Compose startup has been exercised locally, as have real PostgreSQL,
  RabbitMQ and MinIO smoke flows. A reproducible automated Compose-wide
  cross-service scenario, explicit worker scale comparison and real process
  restart test remain unrecorded.

The batch 4 `npm run test:integration` host attempt correctly failed when
`PAYMENT_DATABASE_URL` was absent. The same suite was then run inside the
Compose network and passed 7 files / 18 tests. Exact run details are in
`docs/operations.md`.
