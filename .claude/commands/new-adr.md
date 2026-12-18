---
description: Create a new ADR for ParikshaHub using the standard template.
argument-hint: <title>
allowed-tools: Read, Write, Glob
---

ADR title: $ARGUMENTS

1. Find the next sequential ADR number by listing `docs/adr/` (create the
   directory if it doesn't exist; start at `0001`).
2. Create `docs/adr/NNNN-<kebab-case-title>.md` using the ADR template from
   the `docs-and-git` skill (Context, Decision, Alternatives considered,
   Consequences).
3. Ask for or infer the context and alternatives from the current
   conversation/change — never leave a section as unexplained filler text.
4. Report the file path created and remind the user to link it from
   `docs/solution.md`'s ADR list.
