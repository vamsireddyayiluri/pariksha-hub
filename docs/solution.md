# Solution Document

## Requirements derived from the brief

The five priority scenarios are implemented as durable vertical slices:

1. Payment callbacks are reconciled by authoritative gateway status; payment,
   gateway transaction and callback records remain idempotent.
2. Allocation is deterministic and persists under a serializable transaction,
   locked capacity counters and unique applicant/seat constraints.
3. Admit-card work is leased, prioritized as urgent/bulk, recoverable after a
   worker crash, and versioned to one deterministic object per candidate/card.
4. Scanning uploads are resumable by checksummed chunk and deduplicated by
   batch key and image content hash.
5. Revised keys remain provisional while all affected sheets are re-scored and
   normalized; only the completed barrier promotes the key to final.

## Conflicts and decisions

The resolved implementation judgements are recorded in
[`assumptions.md`](./assumptions.md), including normalization population and
zero-variance behavior, payment authority, accessibility reservation, scan
manifest/OCR format, hub ownership, local PDF scope, and provisional
revised-key promotion.

## Architecture diagram

```text
React role-based operations UI
  -> candidate service -> PII-minimized admin lists + ExamAdmin-only detail
  -> polls persisted allocation/admit/scanning/rescore state
  -> payment service -> payment schema -> payment outbox -> RabbitMQ
  -> allocation service -> allocation job schema
       -> allocation worker -> locked capacity + assignments -> outbox
  -> admit-card service -> admit-card jobs
       -> urgent/bulk worker -> MinIO admit-cards -> verification/outbox
  -> scanning service -> owned hubs + resumable chunks in MinIO
       -> scanning worker -> deduplicated sheet records -> outbox
       -> RabbitMQ scoring.scan-sheets
  -> scoring service -> inbox + candidate links + provisional key/rescore job
       -> scoring worker -> initial raw scores or durable PENDING_ANSWERS
       -> rescore items + normalized scores -> final key/outbox
```

## Service and worker boundaries

Each service owns its Prisma schema. Routes validate with Zod, services carry
business decisions, and repositories are the only database-writing layer.
Workers hold time-bound leases and safely resume persisted progress. Services
publish durable events through transactional outboxes rather than from route
handlers.

## ADRs

- [`0001-isolated-payment-postgres.md`](./adr/0001-isolated-payment-postgres.md)
- [`0002-hosted-demo-deployment.md`](./adr/0002-hosted-demo-deployment.md)

## Scenario pass/fail table

| Scenario | Local implementation | Runtime evidence |
|---|---|---|
| 1 — payments | Implemented | Scenario 1 local 4/4; infrastructure 3/3; duplicate/late/waiver/PostgreSQL/RabbitMQ checks passed |
| 2 — allocation | Implemented | Scenario 2 passed; >100 population, deterministic rerun, capacity/accessibility, concurrency fakes and live persisted run verified |
| 4 — admit cards | Implemented | Scenario 4 passed; out-of-order v1/v2, retry/lease and latest-download checks passed; real PDF generated/downloaded locally |
| 7 — scanning | Implemented | Scenario 7 passed; ownership, duplicate intake, checksum/resume fakes passed; real MinIO chunk upload and assembly completed locally |
| 10 — re-scoring | Implemented | Scenario 10 passed; duplicate/retry intake tests passed; real revised-key jobs completed and candidate-scoped change history rendered |

## Verification summary

- Unit: 19 files, 69 tests passed.
- Integration: 7 files, 18 tests passed through the Compose tools network.
- P0 local scenarios: 4 files, 5 tests passed; Scenario 1 infrastructure:
  3 tests passed.
- Lint, typecheck and production build passed.
- Local 20,000-applicant load run: concurrency 8, seed 20261220,
  185,195.474 applicants/sec, 13.456 ms average, 19.375 ms p95, 0 errors.
- Browser validation covered candidate application/payment, admin waiver,
  allocation, scan upload, card generation/download, revised-key rescore,
  and candidate score history.

## Known bugs and limitations

- Infrastructure migrations, additive schema changes and local integration tests
  have run. Recovery tests use deterministic lease/retry/process-state
  simulation; this is not evidence of a real OS process-kill test.
- The admit-card PDF is valid and deterministic but intentionally omits
  photographic/image rendering.
- Result publication, candidate-data APIs and several non-priority consumers
  remain outside this implementation. Candidate admin lists are intentionally
  minimal; the separate detail route is not called by the current UI.
- Exactly-once objection refunds remain explicit follow-up work.
- Scanned images without supplied OCR answers are durably retained as
  `PENDING_ANSWERS`; no image-to-answer OCR implementation is claimed.
- The 20,000-applicant load result is a scaled-down in-memory/local runner, not
  evidence of production-scale 9 lakh capacity.
- The assessment deployment remains **Not deployed**. An optional Vercel +
  Render hosted-demo runbook is documented in
  [`deployment.md`](./deployment.md); it is explicitly demo-only because real
  production authentication is not implemented.

## AI-usage log

See [`ai/usage-log.md`](./ai/usage-log.md) for the append-only record of what AI
generated, what was checked, and what changed before acceptance.

## Repository and submission review

- Branch reviewed: `main`.
- Git remote: `origin` (`vamsireddyayiluri/pariksha-hub`).
- The prior baseline commits are present on `main`, but the P0 implementation,
  tests, migrations and documentation are currently uncommitted in the local
  worktree.
- No push was performed. The project instruction says not to push after the
  stated assessment deadline.
- `.env` is ignored and untracked; only `.env.example` is included.
- The root assessment PDF is currently an untracked personal assessment
  attachment and is not required in Git; exclude it when staging.
- Documentation review found 49 Express route declarations and 47 OpenAPI path
  entries; method overlap accounts for the difference.
- Ten Prisma migration files are present across the six service schemas.
- Recommended local commit grouping, if the assessor wants Git history:
  infrastructure/database, payments/candidate, allocation, cards/scanning,
  scoring, web, tests, then docs. Use conventional-commit messages and do not
  create one giant commit.
