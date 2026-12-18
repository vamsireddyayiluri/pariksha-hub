---
description: Plan, implement tests for, run, and report on one numbered ParikshaHub scenario (1-18).
argument-hint: <scenario-number>
allowed-tools: Read, Write, Edit, Grep, Glob, Bash
---

Scenario number: $ARGUMENTS

1. Look up this scenario in `CLAUDE.md` / `docs/ai/domain-brief.md` and
   restate it plus the invariants it exercises.
2. Plan the test(s) and scenario-runner step needed, naming which simulator
   fault-injection switches are required.
3. Delegate implementation and execution to the `scenario-tester` subagent
   with that plan.
4. Report back: what was implemented, the exact commands run, pass/fail per
   test and invariant, the seed(s) used, and anything left unverified.

Never report a result you have not actually run this session.
