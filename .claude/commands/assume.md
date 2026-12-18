---
description: Record an open-question assumption in docs/assumptions.md for ParikshaHub.
argument-hint: <question>
allowed-tools: Read, Edit
---

Question: $ARGUMENTS

1. Check `docs/assumptions.md` for an existing row covering this question;
   if found, update it instead of duplicating.
2. Otherwise append a new entry using the template at the top of
   `docs/assumptions.md`, with the next sequential ID (`A-0XX`).
3. Fill Options from the realistic choices discussed in this conversation,
   and Decision/Reason only if a decision was actually made — otherwise
   leave both as `TBD` rather than guessing.
4. List affected scenario numbers (see `CLAUDE.md`).
5. Report the ID and the row added/updated.
