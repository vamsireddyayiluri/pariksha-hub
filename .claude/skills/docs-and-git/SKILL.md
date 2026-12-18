---
name: docs-and-git
description: Use when writing commit messages, ADRs, solution.md, events.md entries, keeping openapi.yaml in sync, or README content for ParikshaHub.
---

# Docs & Git

## Rules
1. Commits follow **Conventional Commits**
   (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`), are small, and
   each one leaves the repo in a working state. Never a single giant commit
   per phase.
2. Never push after the stated deadline, regardless of what's finished.
3. Every new ADR uses the template below, saved as
   `docs/adr/NNNN-short-title.md` (zero-padded, sequential).
4. `docs/solution.md` follows the skeleton below and is kept current — not
   written once at the end.
5. Every event type gets one entry in `docs/events.md` using the template
   below, added in the same change that introduces the event.
6. `docs/openapi.yaml` is updated in the same commit as any route change —
   never let it drift from the actual handlers.
7. README must always have: one-command fresh-clone setup, how to run tests/
   scenario runner/load test, how to scale a worker, demo logins, video link,
   and an index of `docs/`.

## ADR template
```markdown
# ADR-NNNN: <title>
## Context
<the problem/forces at play>
## Decision
<what was decided>
## Alternatives considered
<other options and why they were rejected>
## Consequences
<what this makes easier/harder, follow-up work implied>
```

## solution.md skeleton
```markdown
# Solution Document
## Requirements derived from the brief
## Conflicts and open questions, and what we decided
## Architecture diagram
## Service and worker boundaries
## ADRs (links)
## Scenario pass/fail table
## Known bugs and limitations
## AI-usage log (link to docs/ai/usage-log.md)
```

## events.md entry template
```markdown
### `<event.type.name>` (vN)
- **Producer**: <service>
- **Consumers**: <service(s)>
- **Payload**: <shape or link to a schema file>
- **Retry/DLQ rule**: <back-off policy, DLQ name>
- **Idempotency key**: <field used by consumers' inbox tables>
```

## Example — correct: small, conventional, working commit
```
feat(payments): add inbox table and idempotent callback handler

Handles duplicate and late gateway callbacks per invariant 1.
Includes a migration and a unit test for the duplicate case.
```

## Example — don't: giant, non-conventional commit
```
updates

(contains: new Prisma schema, 4 unrelated routes, a half-finished UI page,
no tests, openapi.yaml not updated to match)
```
