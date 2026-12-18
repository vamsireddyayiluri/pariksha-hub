---
description: Run the ParikshaHub definition-of-done checklist against the current change before it's considered finished.
allowed-tools: Read, Grep, Glob, Bash
---

Run through the `definition-of-done` skill's checklist against the current
uncommitted change (`git diff HEAD`):

1. Invariants touched (name numbers, or "none").
2. Failure cases tested — point to the actual test file(s).
3. Idempotent under retry — point to the test proving it, if applicable.
4. Trace ID present — confirm by reading the code, don't assume.
5. No cross-service DB access — grep for cross-schema imports.
6. Assumptions logged — check `docs/assumptions.md` for anything this change
   resolved.
7. Docs updated — check `docs/events.md`/`docs/openapi.yaml`/`docs/solution.md`
   against the change.
8. Typecheck/lint/tests actually run — **run them now** (if scripts exist)
   and paste the real output; if the scaffold doesn't exist yet, say so and
   skip this item rather than fabricating a result.

Report pass/fail per item. If any item fails, do not say the change is done.
