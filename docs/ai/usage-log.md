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
