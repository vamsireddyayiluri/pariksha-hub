# AI Usage Log

Append-only record of AI-assisted work; corrections belong in a new entry.

### 2026-12-19 01:20 IST — Tools profile and RabbitMQ queue integration tests
- **Generated**: Docker Compose `tools` profile for running npm commands
  inside the Compose network; RabbitMQ retry/DLQ, shared-queue, and
  urgent-before-bulk integration tests; deterministic retry jitter and
  correlation-ID logging.
- **Checked**: `docker compose config -q` succeeded;
  `docker compose run --rm tools npm run test:integration` reported
  3 test files and 4 tests passed; `npm run typecheck` passed for config,
  events, and shared workspaces; `npm run lint` passed after excluding the
  standalone CommonJS Claude hook scripts from the ESM/TypeScript lint
  config. An earlier host-run of the integration tests timed out/reset its
  AMQP connection; tests were rerun successfully only inside the Docker
  network as required.
- **How**: Inspected the queue implementations/tests and service directories;
  executed the commands above. The integration output was checked for the
  real RabbitMQ test-file and test counts.
- **Changed before accepting**: Added a persistent `tools-node-modules`
  volume and `tools` profile to `docker-compose.yml`; removed a temporary
  host AMQP probe; excluded `.claude/hooks/**` from ESLint without changing
  Phase 1 hook files; added deterministic event-ID-derived retry jitter and
  correlation ID fields to queue retry logs. Scenario/domain behavior is not
  claimed or marked as passing.

### 2026-12-19 01:29 IST — Phase 3 baseline matrix and assumptions
- **Generated**: `docs/implementation-matrix.md` from the existing repository
  state, plus decisions for assumptions A-001, A-003, A-004, A-005, A-006,
  A-007, and A-008 as requested for the five minimum scenarios.
- **Checked**: Inspected the service, worker, database, queue, and test trees.
  The matrix marks all five domain scenarios and all ten domain invariants
  missing; it does not treat the passing generic RabbitMQ tests as domain
  coverage.
- **How**: Read the current files and searched the workspace paths; checked
  the previously captured real integration result (3 files, 4 tests passed).
- **Changed before accepting**: No domain status was inferred from README
  stubs or planned work. Decisions are recorded in the existing assumption
  entries; unrelated open questions remain TBD.
