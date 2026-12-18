---
description: Append an honest AI-usage log entry to docs/ai/usage-log.md for ParikshaHub.
argument-hint: <summary>
allowed-tools: Read, Edit, Write
---

Summary: $ARGUMENTS

Follow the `ai-usage-log` skill. Append one entry to `docs/ai/usage-log.md`
(creating the file with a one-line heading if it doesn't exist yet) covering,
for the work just done in this session:
- **Generated**: what AI produced.
- **Checked**: what was actually verified (tests run, invariant cross-check,
  manual read) — never pad this with checks that weren't actually done.
- **How**: the exact command(s) or review steps used.
- **Changed before accepting**: what was edited from the raw output, or
  "nothing" if truly unmodified.

Report the entry added.
