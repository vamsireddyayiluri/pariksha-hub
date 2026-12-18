# admit-card-worker (not scaffolded yet)

Will consume the admit-card bulk/urgent queues to generate/regenerate PDF
admit cards (QR-coded) once `admit-card-service` exists, resuming safely after
a kill (no gaps, no duplicates — invariant 8).

Planned for a later phase. Backs scenarios 4, 5, 6.
