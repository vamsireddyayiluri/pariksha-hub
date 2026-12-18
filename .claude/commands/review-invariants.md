---
description: Review the current diff against ParikshaHub's 10 invariants and report violations with file and line.
allowed-tools: Read, Grep, Glob, Bash(git diff *), Bash(git log *)
---

Review the currently staged and unstaged changes (`git diff HEAD`) against
the 10 invariants in `CLAUDE.md`. Delegate this to the `invariant-reviewer`
subagent, giving it the diff. Print its report verbatim, then summarise in
one line per invariant touched: HOLDS, VIOLATED, or UNVERIFIABLE.
