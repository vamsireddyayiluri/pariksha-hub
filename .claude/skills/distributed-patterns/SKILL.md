---
name: distributed-patterns
description: Use when designing, implementing, or reviewing cross-service communication in ParikshaHub — events, queues, workers, retries, idempotency, or the revised-key saga. Trigger on any outbox, inbox, DLQ, lease, or saga work.
---

# Distributed Patterns

## Rules
1. Every state change that must be announced writes the event row to an
   **outbox table in the same DB transaction** as the state change. A
   separate relay process publishes outbox rows to the broker and marks them
   sent. Never publish directly from request/handler code.
2. Every consumer checks an **inbox/idempotency table** (keyed by event ID)
   before applying an event, inside the same transaction as the side effect.
   Reprocessing the same event ID must be a no-op.
3. Every event envelope carries: `eventId`, `eventType`, `version`, `occurredAt`
   (from the injectable clock), `producer`, `correlationId`, `causationId`,
   `payload`. Bump `version` on any breaking payload change; never mutate a
   published shape in place.
4. Consumers must handle duplicate, out-of-order, and older/newer-version
   events without crashing. Prefer idempotent upserts keyed by business ID
   plus version checks over "assume newest wins."
5. Retries use exponential back-off with jitter and a max-attempts cap; past
   the cap, the message goes to a **dead-letter queue**, not silently dropped.
6. Separate **urgent** queues (e.g. single admit-card reissue) from **bulk**
   queues (e.g. mass generation) so urgent work never waits behind bulk work.
7. Apply **back-pressure**: when a downstream/vendor is slow, let the queue
   grow and consumers slow their pull rate — never buffer unbounded in
   memory or drop messages to keep up.
8. Workers hold a **lease/visibility timeout** on the message they're
   processing. If a worker dies mid-job, the lease expires and another worker
   picks the message up — design handlers to be safely re-run from scratch or
   resumed from recorded progress.
9. Multi-step sagas (e.g. revised key → rescore → renormalise → republish)
   are coordinated by each step publishing a completion/failure event that
   triggers the next step; define an explicit **compensating action** for
   each step's failure (e.g. a failed rescore pauses republish and alerts,
   it does not publish stale marks).
10. Never implement a "retry" or "idempotency" that only works on the happy
    path (e.g. catching an error and returning success without checking
    whether the operation actually completed).

## Example — correct: idempotent consumer with inbox check
```ts
await db.transaction(async (tx) => {
  const seen = await tx.inbox.findUnique({ where: { eventId: event.eventId } });
  if (seen) return; // already applied, safe no-op
  await tx.payment.update({ where: { applicationId }, data: { status: 'PAID' } });
  await tx.inbox.create({ data: { eventId: event.eventId, consumedAt: clock.now() } });
});
```

## Example — don't: publish before commit, no inbox check
```ts
await db.payment.update({ where: { applicationId }, data: { status: 'PAID' } });
await broker.publish('payment.confirmed', payload); // crash here = event lost or duplicated
// consumer applies the event again on redelivery with no duplicate check
```
