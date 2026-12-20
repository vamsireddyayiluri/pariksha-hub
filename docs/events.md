# Event Catalogue

The envelope is defined in `packages/events/src/envelope.ts`. Event rows are
written in the owning service's PostgreSQL schema, then relayed through
RabbitMQ. Candidate waiver production, payment inbox consumption, and scanning
sheet intake are implemented and covered by local tests.

### `candidate.fee-waiver-approved` (v1)
- **Producer**: Candidate service
- **Consumers**: Payment service; `PaymentService.applyFeeWaiver` is wired to
  the payment waiver queue
- **Payload**: `applicantId` (UUID), `approvedBy`, `approvedAt` (ISO timestamp)
- **Retry/DLQ rule**: Shared queue consumer applies the configured retry and
  DLQ policy; consumer inbox deduplicates on envelope `eventId`
- **Idempotency key**: `eventId` in the payment schema's `InboxMessage`

### `payment.exam-fee-status-changed` (v1)
- **Producer**: Payment service; the status transition and outbox row are
  inserted in one payment-schema transaction
- **Consumers**: None
- **Payload**: `paymentId`, `applicantId`, nullable `previousStatus`, `status`,
  `amountPaise`, nullable `settlementMethod` (`GATEWAY` or `WAIVER`)
- **Retry/DLQ rule**: Payment outbox relay retains unpublished rows and
  schedules retry with capped exponential delay; broker consumer retry/DLQ
  applies to any bound consumer
- **Idempotency key**: Unique `eventId` in the payment schema's `OutboxMessage`

### `allocation.completed` (v1)
- **Producer**: Allocation worker, only after the serializable assignment transaction commits
- **Consumers**: Admit-card release flow (planned consumer)
- **Payload**: `allocationRunId`, `runKey`, `assignedCount`, `unassignedCount`
- **Retry/DLQ rule**: Allocation outbox relay retries with capped exponential backoff
- **Idempotency key**: `allocation-completed:{allocationRunId}`

### `admit-card.queued`, `admit-card.generating`, `admit-card.ready`, `admit-card.requeued`, `admit-card.failed` (v1)
- **Producer**: Admit-card service/worker
- **Consumers**: Notification and helpdesk read models (planned)
- **Payload**: job/candidate/version, queue intent, output key/checksum or failure details
- **Retry/DLQ rule**: Database leases expire for worker recovery; output key and card row are unique by candidate/version
- **Idempotency key**: deterministic event ID by job/card version and attempt

### `scanning.batch.assembly-requested`, `scanning.sheet.received`, `scanning.batch.completed`, `scanning.batch.failed` (v1)
- **Producer**: Scanning service/worker
- **Consumers**: Scoring service consumes `scanning.sheet.received` from
  `scoring.scan-sheets`, bound by the exact event name
- **Payload**: sheet/batch/candidate provenance plus `hubId`, optional
  `batchKey`, derived/explicit `shiftId`, and optional OCR `answers`
- **Retry/DLQ rule**: RabbitMQ shared retry/DLQ handles event failures and the
  scoring inbox deduplicates `eventId`. Accepted answer-bearing jobs use
  expiring database leases and capped backoff; image-only intake remains
  `PENDING_ANSWERS`.
- **Idempotency key**: batch ID or content hash derived event ID

### `scoring.sheet.scored` (v1)
- **Producer**: Scoring worker, after a durable sheet-intake job is scored
- **Consumers**: Result publication/read-model flow (planned)
- **Payload**: `sheetId`, `candidateId`, `shiftId`, `answerKeyVersion`,
  `rawMarkQuarter`, `wrongAnswers`
- **Retry/DLQ rule**: Worker job updates and scoring outbox rows commit
  atomically; the deterministic event ID is based on sheet and key version
- **Idempotency key**: `SHA-256(sheet-scored:{sheetId}:{answerKeyVersion})`

### `scoring.key.revised`, `scoring.rescore.completed`, `scoring.rescore.failed` (v1)
- **Producer**: Scoring service/worker
- **Consumers**: Result publication/read-model flow (planned)
- **Payload**: job/shift, source and target key versions, reason and completion population
- **Retry/DLQ rule**: scoring lease/work items are resumable; failed jobs block publication and emit an explicit failure
- **Idempotency key**: deterministic job event IDs
