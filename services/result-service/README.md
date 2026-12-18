# result-service (not scaffolded yet)

Will own: the published-result read model (rebuildable from history, invariant
6/7), merit list, revision history.
Will consume: `normalisation.published` and revision events; serves result
lookups independently of scoring services being up.
Will own its own Postgres schema (`result`) once scaffolded.

Planned for a later phase. See [`CLAUDE.md`](/d:/Pariksha-hub/CLAUDE.md) scope
priority — this backs scenarios 6, 12, 13, 14, 18.
