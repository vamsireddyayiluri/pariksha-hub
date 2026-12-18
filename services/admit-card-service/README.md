# admit-card-service (not scaffolded yet)

Will own: admit card records, generation status, QR validity state (invariant 8).
Will consume: allocation/candidate events to know who needs a card generated or
regenerated; publishes `admitCard.generated`/`admitCard.invalidated`.
Will own its own Postgres schema (`admit_card`) once scaffolded — no other
service may read it directly.

Planned for a later phase. See [`CLAUDE.md`](/d:/Pariksha-hub/CLAUDE.md) scope
priority — this backs scenarios 4, 5, 6.
