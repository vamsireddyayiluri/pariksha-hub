---
name: definition-of-done
description: Use before declaring any task, scenario, or feature finished in ParikshaHub, and whenever the /dod command runs. This is the final pre-commit checklist.
---

# Definition of Done

Nothing is "done" until every applicable item below is checked **by actually
running the relevant command**, not by inspection alone.

## Checklist
1. **Invariants touched** — list which of the 10 numbered invariants this
   change affects, even indirectly. If none, say so explicitly.
2. **Failure cases tested** — for each invariant touched, there is a test for
   the failure/edge case (duplicate, crash-mid-way, out-of-order, concurrent),
   not just the happy path.
3. **Idempotent under retry** — if this change adds or touches a consumer,
   handler, or worker job, prove (via test) that processing the same
   message/job twice produces the same end state as once.
4. **Trace ID present** — the correlation ID flows through every new log
   line, outbound call, and emitted event in this change.
5. **No cross-service DB access** — confirm no new code reads or writes a
   table owned by another service (grep for cross-schema Prisma clients/
   imports if unsure).
6. **Assumptions logged** — any open question resolved by judgement call
   during this change is in `docs/assumptions.md`, not just in a commit
   message.
7. **Docs updated** — `docs/events.md`/`docs/openapi.yaml`/`docs/solution.md`
   reflect this change if it touches events, routes, or architecture
   decisions.
8. **Typecheck/lint/tests actually run** — paste the real command and its
   real output (pass or fail); never state "this passes" without having run
   it in this session.

## Example — correct: a completed checklist entry
```
Invariants touched: 1 (fee charged once)
Failure cases tested: duplicate callback (same + different order), late callback after refund
Idempotent under retry: yes — tests/integration/payments/duplicate-callback.test.ts replays the event 3x, asserts single PAID transition
Trace ID present: yes — correlationId logged in callback handler and outbox row
No cross-service DB access: confirmed, only payments schema touched
Assumptions logged: A-006 (callback vs status-query precedence) added to docs/assumptions.md
Docs updated: docs/events.md updated with payment.confirmed v2
Tests run: `npm run test -w services/payments` — 14 passed, 0 failed
```

## Example — don't: declaring done without evidence
```
Should be fine, handles duplicates and I'm pretty sure the tests pass.
```
(No command was run, no invariant named, no assumption logged — this is not done.)
