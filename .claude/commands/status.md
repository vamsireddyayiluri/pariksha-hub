---
description: Produce the scenario pass/fail table for ParikshaHub from real test results — never guessed.
allowed-tools: Read, Grep, Glob, Bash
---

Build a pass/fail table for all 18 scenarios (`CLAUDE.md` has the numbered
list):

1. For each scenario, look for its test file under `tests/scenarios/`.
2. If a test file exists, run it (and/or the scenario runner:
   `npm run scenario -- <n>`) now and record the real result.
3. If no test file exists yet, mark the scenario `NOT IMPLEMENTED` — never
   mark it passing or failing without a real run.
4. If the scaffold/scripts don't exist yet at all, report that plainly and
   output a table where every scenario is `NOT IMPLEMENTED`, rather than
   fabricating results.
5. Output a markdown table: `| # | Scenario | Status | Evidence |` where
   Evidence is the command run and its outcome, or "no test file" / "no
   scaffold yet".
