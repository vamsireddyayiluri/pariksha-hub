---
description: Add a new event type to ParikshaHub's event catalogue, with envelope, version, producer/consumer docs, and a test.
argument-hint: <event-name>
allowed-tools: Read, Write, Edit, Grep, Glob
---

Event name: $ARGUMENTS

1. Define the event envelope per the `distributed-patterns` skill
   (`eventId`, `eventType`, `version`, `occurredAt`, `producer`,
   `correlationId`, `causationId`, `payload`), starting at version 1 unless
   told otherwise.
2. Add an entry to `docs/events.md` using the template in the `docs-and-git`
   skill: producer, consumer(s), payload shape, retry/DLQ rule, idempotency
   key.
3. Add/point to the type definition in `packages/events` (or state that the
   package doesn't exist yet if scaffolding hasn't happened).
4. Add a test asserting: the producer writes this event via the outbox in
   the same transaction as its state change, and at least one consumer
   applies it idempotently (duplicate delivery is a no-op).
5. Report exactly what was created/updated, or what's missing to do so
   (e.g. no `packages/events` yet).
