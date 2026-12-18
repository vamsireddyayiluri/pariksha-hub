---
name: database-prisma
description: Use when designing or changing Prisma schemas, migrations, or queries for ParikshaHub services — ownership boundaries, invariant-enforcing constraints, seat-counter concurrency, or read models.
---

# Database & Prisma

## Rules
1. Each service has its **own Prisma schema and migration history**; no two
   services' schemas may point at tables the other owns. Cross-service data
   needs are satisfied by events/read models, never a shared table or a join
   across service databases.
2. Encode invariants as **unique constraints**, not just application checks:
   one fee payment per applicant (`@@unique([applicantId, feeType])`), one
   seat per candidate (`@@unique([candidateId])` on the seat-assignment
   table), one score per sheet per key version
   (`@@unique([sheetId, keyVersion])`).
3. Every multi-step state change that must be atomic runs in a single Prisma
   `$transaction` with an explicit isolation level
   (`Serializable` for allocation/seat-counter logic; `ReadCommitted` is the
   default elsewhere unless a specific race requires stronger isolation).
4. Seat-counter updates use **`SELECT ... FOR UPDATE`** (via
   `$queryRaw`/`$transaction`) or a single **conditional update**
   (`UPDATE centres SET seats_used = seats_used + 1 WHERE id = $1 AND
   seats_used < seats_capacity`) and check the affected-row count — never
   read-then-write without a lock or condition.
5. Migrations are additive and reversible where practical: add nullable/
   defaulted columns first, backfill, then tighten constraints in a later
   migration. Never hand-edit a generated migration file; generate a new one.
6. Add indexes for every hot lookup path (admit card by QR token, result by
   roll number, sheet by batch ID) — confirm with `EXPLAIN` once the query
   exists, not by guessing.
7. Read models (admit card status, result lookup, QR check) must be
   **rebuildable from the event history alone** — never hand-patched, never
   the only copy of the truth.
8. Money columns are `Int` (paise) or `Decimal`/`numeric`; mark columns are
   `Int` (quarter-marks, i.e. raw score × 4) or `Decimal`. Never `Float` for
   either.

## Example — correct: conditional update enforcing the seat invariant
```ts
const result = await prisma.$executeRaw`
  UPDATE centre_shift_capacity
  SET seats_used = seats_used + 1
  WHERE centre_id = ${centreId} AND shift_id = ${shiftId}
    AND seats_used < seats_capacity
`;
if (result === 0) throw new ConflictError('Centre/shift is full');
```

## Example — don't: read-then-write race on the same counter
```ts
const centre = await prisma.centreShiftCapacity.findUnique({ where: { id } });
if (centre.seatsUsed < centre.seatsCapacity) {
  await prisma.centreShiftCapacity.update({
    where: { id },
    data: { seatsUsed: centre.seatsUsed + 1 }, // two concurrent requests both read "used < capacity" and both write — overfill
  });
}
```
