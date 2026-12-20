# ADR-0001: Isolated payment development database

## Context
The existing Compose Postgres volume has credentials that do not match the
current local configuration. Recovery could risk existing data and delay
Scenario 1 verification.

## Decision
Keep the existing `postgres` service and `postgres-data` volume unchanged.
Add a separate `postgres-dev` Compose service using `postgres-dev-data`, port
5433 on the host, and local-only development credentials. Point the payment
workspace and tools container at this instance.

## Alternatives considered
- Recover or reset the existing Postgres credentials: rejected because it
  risks or alters the existing database volume.
- Use a hosted database: rejected because this project is scoped to run
  locally.

## Consequences
Payment migrations and integration tests use an isolated clean database.
Other services continue to use the original Postgres configuration unless
explicitly redirected. The new container was created, but its health and
connectivity still need confirmation before the payment migration can run.
