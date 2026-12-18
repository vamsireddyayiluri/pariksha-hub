# Implementation Matrix — Phase 3 Baseline

Status is based on repository code and tests inspected on 2026-12-19, not
plans or README stubs. **No exam-domain slice is implemented yet.**

## Minimum-tier scenarios

| Scenario | Acceptance criteria | Owner | Tables / events / queues currently present | Failure cases and tests currently present | Dependencies / status |
|---|---|---|---|---|---|
| 1 — Payment timeout, duplicate success callback, one callback an hour late | A ₹500 fee is charged at most once; waived candidates do not pay; callback duplicates and late delivery are reconciled by the authoritative status query. | `payment-service`; waiver approval originates in candidate domain. | None. No payment schema, tables, API, payment event, or payment queue. The generic `payment.test-event` v1 is not payment behavior. | No payment tests or scenario runner. RabbitMQ retry/DLQ integration tests cover generic queue delivery only. | Depends on candidate/payment schemas, outbox/inbox, gateway simulator, event relay, and scenario runner. **Missing.** |
| 2 — 9 lakh deterministic allocation, capacity and accessibility | Order by district preference, application time, then ID; allocate accessibility candidates to the configured per-centre ground-floor pool first; never overfill; same inputs produce identical assignments. | `allocation-service` and `allocation-worker`. | None. No candidate/centre/seat/capacity tables or allocation events/queues beyond generic queue names. | No allocation or fast-check property tests. Queue tests do not prove allocation invariants 2/3. | Depends on allocation schema, serializable/conditional capacity updates, seeded RNG, and fast-check. **Missing.** |
| 4 — Admit-card run survives worker kill | Generate one PDF per candidate/version to MinIO; a killed worker's job is redelivered; no gaps or duplicate cards. | Admit-card service and worker. | None. MinIO buckets exist; no card/job tables, card events, or card queues. | No admit-card worker or kill/restart test. | Depends on card schema, durable job queue, lease/redelivery, MinIO helper, and service/worker containers. **Missing.** |
| 7 — Broken/resumed hub upload and duplicate batch | Resume chunked uploads with checksums; deduplicate batches and sheets by content hash; preserve every sheet without duplicate scoring. | Scanning service, scanning worker, scanning-hub simulator. | None. Generic `scanning.urgent` / `scanning.bulk` names and generic queue topology exist; no scanning tables/events or upload implementation. | No upload simulator or sheet tests. Queue integration tests do not test upload, checksum, or sheet deduplication. | Depends on scanning schema, MinIO multipart/chunk handling, inbox/dedupe constraints, and simulator. **Missing.** |
| 10 — Revised key and rescoring | Support multi-correct and dropped questions; change three answers/drop one; rescore affected sheets; create a new normalisation version; explain each candidate's mark change; do not publish partial/stale work after failure. | Scoring service and scoring worker. | None. No sheet/score/key/normalisation tables, events, or queues. | No scoring or revised-key tests. | Depends on versioned scoring data, exact numeric policy, durable rescore jobs, completion barrier, and retry/compensation path. **Missing.** |

### Existing infrastructure evidence (not scenario completion)

- `packages/shared/src/queue` declares durable event queues, retry queues and
  DLQs; supports manual acknowledgements, exponential TTL retry, and a
  sequential urgent-before-bulk poller.
- `tests/integration/queue` has real RabbitMQ tests. From the tools container,
  `docker compose run --rm tools npm run test:integration` reported **3 test
  files passed, 4 tests passed**: retry-to-DLQ, retry-then-success, two
  consumers sharing a queue, and urgent work before bulk backlog.
- There is no outbox/inbox or database package implementation, no runnable
  service/worker entry point, and `npm run scenario` remains a placeholder.

## Invariants

| # | Current enforcement mechanism | Test proving it |
|---|---|---|
| 1 | None. No payment state, transaction, unique fee constraint, callback dedupe, or waiver flow. | None. |
| 2 | None. No seat inventory or capacity update. | None. |
| 3 | None. No allocation implementation or persisted candidate-seat assignment. | None. |
| 4 | None. No sheet ingestion/scoring data or dedupe constraint. | None. |
| 5 | None. No score, key-version, or normalisation-version data. | None. |
| 6 | None. No scoring completion barrier or result publication/read model. | None. |
| 7 | None. No result revisions, reasons, or department notification flow. | None. |
| 8 | None. No admit-card/selection validity state or QR check. | None. |
| 9 | None. No notification delivery state or channel idempotency. | None. |
| 10 | None. No authentication/authorization or candidate-data endpoints exist yet. | None. |

## Other scenarios (not started)

Effort figures are rough implementation estimates after the minimum-tier
foundation, not measured durations.

| # | Depends on | Rough effort |
|---|---|---:|
| 3 — Centre cancellation and reallocation | Scenario 2 allocation, scenario 4 card invalidation/reissue, notification delivery | 2–3 h |
| 5 — Photo update regenerates one card urgently | Scenario 4 card versioning and urgent queue | 1–2 h |
| 6 — Mass downloads during generation | Scenario 4 card status/read model and download path | 2–3 h |
| 8 — Unreadable sheets wait only where necessary | Scenario 7 ingestion, scoring completion/publication rule | 2–3 h |
| 9 — Paid objections and exactly-once refunds | Scenario 1 payments, versioned keys, refund idempotency | 2–3 h |
| 11 — Worker crash during large rescore | Scenario 10 versioned rescore jobs and retry | 2–3 h |
| 12 — Exact-time publication and peak lookups | Scenario 10 completion barrier, result read model, injectable clock | 3–4 h |
| 13 — Dropped SMS and alternate-channel recovery | Notification worker and SMS/WhatsApp simulators | 2–3 h |
| 14 — Post-publication correction and offline department | Scenario 10 revisions, signed department event delivery/retry | 3–4 h |
| 15 — Late/out-of-order attendance | Scanning ingestion and attendance event ordering | 1–2 h |
| 16 — Corrupt sheet isolation | Scenario 7 ingestion validation and per-message DLQ | 1–2 h |
| 17 — Event schema versions side by side | Event envelope/version convention and at least two consumer versions | 1–2 h |
| 18 — Rebuild merit list from history | Scoring, normalisation, publication history and deterministic ordering | 2–3 h |
