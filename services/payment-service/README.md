# Payment service — Scenario 1 slice

The service owns the `payment` PostgreSQL schema. It creates one exam-fee
payment per applicant using the database unique constraint, and sends the
payment ID to the gateway as its idempotency key. A callback is queried
against the gateway before applying its status; the callback and authoritative
query result are retained in the payment schema. Payment status transitions
and `payment.exam-fee-status-changed` outbox rows share one transaction.

The service handles `candidate.fee-waiver-approved` events through its inbox
table and does not read candidate-owned tables. The RabbitMQ consumer and
outbox relay are not wired yet, so waiver events must not be claimed as
end-to-end operational.

Routes:

- `POST /payments/exam-fee` — create or return the single exam-fee payment.
- `GET /payments/:paymentId` — retrieve the payment state.
- `POST /payments/gateway/callback` — reconcile a gateway callback using the
  status-query result as authoritative.

The payment API, gateway simulator, and database integration tests have been
authored but not run. Scenario-runner execution remains pending.
