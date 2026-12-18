# scoring-service (not scaffolded yet)

Will own: per-sheet marks, answer-key versions, normalisation runs (invariant 5).
Will consume: scored-sheet events from `workers/scoring-worker`; publishes
`sheet.scored`/`normalisation.published`.
Will own its own Postgres schema (`scoring`) once scaffolded.

Planned for a later phase. See [`CLAUDE.md`](/d:/Pariksha-hub/CLAUDE.md) scope
priority — this backs scenarios 8, 10, 11, 15, 16.
