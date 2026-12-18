---
name: ai-usage-log
description: Use whenever AI-generated or AI-assisted code, tests, or docs are produced for ParikshaHub, and whenever the /log-ai command runs. The submission must report AI use honestly.
---

# AI Usage Log

The brief requires reporting, in `docs/solution.md`, where AI was used and
how its output was checked. `docs/ai/usage-log.md` is the raw, append-only
source of truth that `solution.md`'s summary is drawn from.

## Rules
1. Append one entry per meaningful AI-assisted change — not per keystroke,
   but per feature/fix/test batch (roughly, per commit or small group of
   commits).
2. Never retroactively rewrite or delete a past entry; corrections are new
   entries that reference the old one.
3. Each entry must name: what was generated, what was actually checked
   (tests run, manual read, diff against invariant), how it was checked
   (exact command or review method), and what was changed from the raw
   output before it was accepted.
4. If AI output was accepted unmodified, say so plainly — don't pad the entry
   to look more reviewed than it was.
5. If AI output was rejected or reverted, log that too, with why — this is
   evidence of judgement, which is explicitly part of how the submission is
   scored.

## Entry template
```markdown
### <ISO date/time> — <short title>
- **Generated**: <what the AI produced, e.g. "outbox relay worker + migration">
- **Checked**: <tests run / invariant cross-checked / manually traced>
- **How**: <exact command(s) or review steps>
- **Changed before accepting**: <what was edited, or "nothing">
```

## Example — correct: honest, specific entry
```markdown
### 2026-12-19 14:20 — Outbox relay worker
- **Generated**: initial outbox relay poll loop and Prisma migration for `payments.outbox`.
- **Checked**: ran `npm run test -w services/payments`, added a crash-mid-publish test, verified invariant 1 by re-running the scenario-1 runner 5x.
- **How**: `npm run scenario -- 1 --seed 42` (and 4 other seeds), all passed.
- **Changed before accepting**: fixed the generated poll loop — it had no back-off between empty polls (would busy-loop); added `setTimeout` back-off and a graceful-shutdown hook.
```

## Example — don't: vague, unverifiable entry
```markdown
### today — added stuff
- Used AI to write the payments code. Looks good.
```
(No specifics on what was checked or how — this does not satisfy the brief's
honesty requirement and will not survive a live walkthrough question.)
