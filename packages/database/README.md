# Database package

Each service owns a separate PostgreSQL schema, Prisma schema file, migration
history, and generated Prisma client. Services must import only their own
client entry point; no shared client exposes another service's tables.

| Service | PostgreSQL schema | Prisma schema |
|---|---|---|
| Candidate | `candidate` | `prisma/candidate/schema.prisma` |
| Payment | `payment` | `prisma/payment/schema.prisma` |
| Allocation | `allocation` | `prisma/allocation/schema.prisma` |
| Admit card | `admit_card` | `prisma/admit-card/schema.prisma` |
| Scanning | `scanning` | `prisma/scanning/schema.prisma` |
| Scoring | `scoring` | `prisma/scoring/schema.prisma` |

Every schema owns its own `OutboxMessage` and `InboxMessage` tables. Domain
records are likewise local to their owning service. UUIDs in another
service's schema are scalar references only, never Prisma relations.

Run `npm run db:generate --workspace packages/database` after changing a
schema, then `npm run db:migrate` to deploy committed migrations. The seed
script inserts only deterministic local demo fixtures.

Payment Scenario 1 uses the separate `postgres-dev` Compose service and
`postgres-dev-data` volume on host port 5433. It does not reuse or alter the
original `postgres-data` volume.
