# scanning-service (not scaffolded yet)

Will own: sheet-image upload batch records, dedupe/idempotency state for hub
uploads, unreadable-sheet review queue state (invariant 4).
Will consume: hub upload events from the `scanning-hub` simulator; publishes
`sheet.received`/`sheet.flaggedForReview`.
Will own its own Postgres schema (`scanning`) once scaffolded. In this phase,
`workers/scanning-worker` already owns the `scanning` schema as a placeholder
for this service's eventual tables (see the Prisma ADR under `docs/adr/`).

Planned for a later phase. See [`CLAUDE.md`](/d:/Pariksha-hub/CLAUDE.md) scope
priority — this backs scenarios 7, 8, 15, 16.
