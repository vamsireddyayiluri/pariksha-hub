# Implementation Matrix — Final P0 Snapshot

Status is based on current source, migrations and executed evidence. Local
simulations are distinguished from real PostgreSQL, RabbitMQ and MinIO runs.

## P0 scenarios

| Scenario | Implementation | Executed evidence | Remaining limitation |
|---|---|---|---|
| 1 — Payment | Candidate application/waiver outbox, idempotent payment, authoritative callback query, payment inbox/outbox relay | Local scenario 4/4; infrastructure scenario 3/3; payment integration 3/3; real local UI/payment flow | Objection refunds are outside P0 |
| 2 — Allocation | Complete candidate population fetched server-side, deterministic allocation, serializable persistence, locked capacity, unique assignments | Scenario 2 passed; >100/multipage, exhaustion, accessibility, rerun and concurrency-fake tests passed; live persisted run completed | No real multi-worker PostgreSQL load or 9-lakh proof |
| 4 — Admit cards | Durable jobs, urgent/bulk queues, leases, version ordering, unique PDF/object, latest-version download and QR verification | Scenario 4 passed; v2-first/v1-late, retry and stale-download tests passed; real MinIO PDF generated/downloaded | Recovery is simulated, not a real OS kill |
| 7 — Scanning | Owned hubs, checksummed resumable chunks, unique batches/sheets, MinIO, lease recovery, exact scanning event | Scenario 7; ownership/resume/checksum/duplicate tests passed; real local file upload reached `COMPLETE` | Real process-kill and exact PostgreSQL/MinIO fault interleaving remain deferred |
| 10 — Re-scoring | Scan-event inbox/candidate link, durable answer-bearing intake, provisional/final key barrier, versioned normalization and candidate-safe explanations | Scenario 10; duplicate/retry/mismatch tests passed; real revised-key jobs completed and candidate history rendered | Image-only sheets require OCR before final scoring |

## Current verification

- Unit: 19 files, 69 tests passed.
- Integration: 7 files, 18 tests passed through the Compose tools network.
- P0 local scenarios: 4 files, 5 tests passed; Scenario 1 infrastructure:
  3 tests passed.
- Lint, typecheck and production build passed.
- Local 20,000-applicant load: concurrency 8, seed `20261220`, 0 errors.
- All Prisma migrations generated and applied; generated clients include Windows
  and Debian OpenSSL runtimes.
- Real local browser verification covered the four role workspaces.

## Invariants

| # | Current enforcement | Evidence / limitation |
|---|---|---|
| 1 | Unique applicant/fee, gateway transaction and callback records; authoritative query; transactional waiver/payment state and outbox; payment inbox | Unit, fault, PostgreSQL, RabbitMQ, duplicate and late callback checks pass |
| 2 | Serializable allocation, locked/conditional counters and unique seat constraints | Capacity property/fake concurrency and live persisted run pass |
| 3 | Canonical input, deterministic application-time/ID order, one assignment, input-hash rerun lookup | Deterministic rerun and duplicate allocation tests pass |
| 4 | Content hashes, unique chunks/sheets/batches, scan event inbox and scoring intake idempotency | Scenario 7, ownership, duplicate event, retry and resume tests pass |
| 5 | Image hash/object key, key version and normalization provenance retained; candidate DTO omits source access | Engine and revised-version API/UI evidence pass |
| 6 | Every rescore item must normalize before completion/key promotion | Scenario 10 and worker progress checks pass; general result publication is outside P0 |
| 7 | Revised/final/superseded keys and persisted score revisions include reasons | Real revised jobs and candidate change history rendered |
| 8 | Transactional latest-version card ordering, replaced state, current QR token and protected download | v2-first/v1-late and stale-download tests pass |
| 9 | Not implemented; notification delivery is outside P0 | No invariant-9 claim |
| 10 | Backend demo roles, candidate-scoped reads, hub ownership and PII-minimized admin DTOs | Role denial, hub ownership, PII shape and browser workspace checks pass |

## Explicitly not completed

- OCR conversion of image-only scanning.
- Real OS process-kill demonstration.
- Exact PostgreSQL/MinIO failure interleaving under multi-process load.
- Production identity provider and production deployment.
- Result publication, notifications and objection refunds outside the P0 scope.
- Nine-lakh production-capacity evidence.
