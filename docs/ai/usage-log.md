# AI Usage Log

Append-only record of AI-assisted work; corrections belong in a new entry.

### 2026-12-20 22:20 IST — Hosted demo deployment preparation
- **Generated**: Render-compatible `PORT` handling for all six HTTP services
  and the payment simulator; a configurable public simulator checkout origin;
  Vercel/Render deployment runbook; hosted-demo ADR, assumption and README
  links; and environment examples.
- **Checked**: `npm run typecheck` passed for all workspaces;
  `npm run lint -- --quiet` passed; `npm run build` passed for all workspaces.
  The focused simulator unit command passed 1 file / 3 tests. A compiled
  simulator started with injected `PORT=41001`; `/health` returned `ok` and a
  created transaction returned a checkout URL under the configured public
  origin.
- **How**: ran the exact commands above from the repository root, called the
  running simulator over HTTP, and inspected `git diff --check` plus Prettier
  checks. Prisma regeneration was attempted but hit an existing Windows
  `EPERM` file-lock rename; the subsequent full build succeeded from the
  generated clients already in the workspace.
- **Changed before accepting**: retained the production guard against trusted
  demo headers, made the hosted configuration explicitly demo-only with
  synthetic data, corrected readiness guidance to match the implemented DB
  checks, normalized the simulator public URL, and formatted the changed
  TypeScript. No cloud resources or secrets were created.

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

### 2026-12-19 01:59 IST — Scenario 1 payment slice (initial implementation)
- **Generated**: Payment-service API, Prisma repository with transactional
  status-change outbox writes and waiver inbox deduplication; payment event
  contracts; configurable HTTP gateway simulator; focused unit and PostgreSQL
  integration tests; OpenAPI/events docs and status-matrix updates.
- **Checked**: No tests, builds, typechecks, lint, dependency installs, or
  Compose commands were run, as requested. The changed service, repository,
  simulator, schemas, tests, and docs were read manually. Test files are
  authored but their results are unknown.
- **How**: Manual source review only; the user explicitly paused verification.
- **Changed before accepting**: Expanded the initial in-process simulator
  scaffold into an HTTP API and added the payment-service integration code.
  Documentation now labels the slice unverified and notes the candidate
  waiver producer, RabbitMQ consumer/relay, and scenario runner are pending.

### 2026-12-19 02:44 IST — Isolated payment development database
- **Generated**: Added a separate `postgres-dev` Compose service and
  `postgres-dev-data` volume, redirected the payment workspace's local
  connection example and tools-container URL, and documented the decision in
  ADR-0001.
- **Checked**: `docker compose config -q` succeeded. Compose reported creating
  the new volume and container. A local TCP probe on port 5433 returned
  `False`; the Docker CLI then hung while starting/inspecting the container.
  No Prisma connection or migration succeeded, and the original
  `postgres-data` volume was not targeted.
- **How**: Inspected Compose configuration and volume names; ran the Compose
  config check, targeted `postgres-dev` startup, and
  `Test-NetConnection localhost -Port 5433`.
- **Changed before accepting**: No prior database files or volumes were
  removed or modified. The new service's runtime status remains unverified.

### 2026-12-19 — Scenario 1 verification attempt
- **Generated**: No implementation or tests.
- **Checked**: Inspected the Scenario 1 brief, testing skill, payment service,
  gateway simulator, payment integration tests, Compose tools configuration,
  and scenario-runner script. No commands or tests could be run: this session
  did not expose a command-execution tool.
- **How**: Read-only source inspection; no test or invariant result is claimed.
- **Changed before accepting**: No implementation matrix or payment code was
  changed. The runner is still a placeholder; the payment outbox relay and
  shared scenario invariant checker are not present.

### 2026-12-19 21:10 IST — Local payment checks and allocation domain core
- **Generated**: Added a seeded deterministic allocator, shared local checks
  for invariants 2 and 3, a Scenario 2 runner, a mocked payment idempotency
  property test, local/infra modes for the scenario command, and an explicit
  deferred-infrastructure test list.
- **Checked**: `npm run test:unit` — 9 files, 43 tests passed;
  `npm run scenario -- 1 --seed 7` — 1 file, 4 local tests passed;
  `npm run scenario -- 2 --seed 42` — 1 local scenario test passed;
  `npm run typecheck`, `npm run lint`, and `npm run build` passed.
  The allocation property test ran 100 cases with seed `20261219`; the
  payment property test ran 30 cases with seed `7` in the scenario run.
- **How**: Ran the commands above from the repository root. No Docker,
  PostgreSQL, RabbitMQ, MinIO, database migration, integration test, or
  end-to-end test was run.
- **Changed before accepting**: The first payment property-test draft imported
  the gateway simulator across a workspace boundary and failed at runtime;
  replaced it with a typed idempotent gateway test double, keeping production
  code unchanged. Pinned fast-check to the existing compatible 3.x line after
  the latest major exposed CommonJS/module-resolution incompatibility. No
  automatic audit fix was run; npm reported 12 dependency audit findings.

### 2026-12-20 — Five priority scenario implementation
- **Generated**: route/service/repository and durable worker verticals for
  allocation, admit cards, scanning and revised-key re-scoring; shared outbox
  relay integration; Prisma migrations/generated clients; React operations UI;
  scenario contracts for 4 and 7; runtime/package wiring; OpenAPI, event,
  assumption, matrix and solution documentation.
- **Checked**: `npm run typecheck` passed across all workspaces;
  `npm run build` passed across all workspaces and Vite produced the web
  bundle; `npm run db:generate -w packages/database` generated all six Prisma
  clients. Prisma migration SQL was generated with `prisma migrate diff`.
  Existing source was manually reviewed for service-owned schema access and
  version/idempotency fields. No test command, Docker service, database
  migration execution, RabbitMQ, or MinIO runtime check was run, as requested.
- **How**: Executed the exact commands above, inspected command exit codes, and
  reviewed the generated service/worker/schema files and invariants 1-5/8.
- **Changed before accepting**: Replaced direct generated-client imports with
  workspace package exports, added allocation/admit-card/scanning outbox
  relays, changed revised-key promotion to occur only at the completion
  barrier, added bounded attempts/backoff, made UI progress reflect returned
  job data rather than an artificial sequence, and added QR-token validity
  lookup. Existing 12 dependency audit findings were not auto-fixed.
  After the read-only invariant review, canonical allocation reruns were keyed
  by input hash and card completion now invalidates older READY versions.

### 2026-12-20 16:25 IST — Priority scenario runtime validation
- **Generated**: cross-platform Prisma binary-target configuration and
  conflict-safe local PostgreSQL port configuration; no new domain behavior.
- **Checked**: all five local scenario commands passed with seed 42 (1: four
  tests; 2: one; 4: one; 7: two; 10: one). `docker compose run --rm tools npm
  run test:integration` passed 9 files / 15 tests. Live API smoke results:
  payment `SUCCEEDED`, allocation `COMPLETED` with 1 assignment, admit card
  `READY`, scanning `COMPLETE` with one uploaded chunk, and re-score
  `SUCCEEDED` with `1/1` processed plus key versions
  `1:SUPERSEDED,2:FINAL`.
- **How**: Ran the exact scenario and integration commands above; called the
  running services and polled durable job status while PostgreSQL, RabbitMQ
  and MinIO were active. Prisma clients were generated for both Windows and
  Debian OpenSSL runtimes.
- **Changed before accepting**: removed migration SQL BOM bytes, added
  `debian-openssl-1.1.x` binary targets, changed the host PostgreSQL default
  to 55432 to avoid the unrelated Windows PostgreSQL listener, and corrected
  smoke fixtures to use canonical scan manifest hashing and valid IDs.

### 2026-12-20 16:30 IST — UI review fixes and final validation
- **Generated**: focus-trapping confirmation dialog, Escape/focus restoration,
  mobile navigation drawer, inline UUID errors, real loading/empty-state use,
  and explicit 403/404/session-expired route views.
- **Checked**: ran `npm run lint` (passed), `npm run typecheck` (passed),
  `npm run build -w apps/web` (passed), opened http://127.0.0.1:5173 in the
  integrated browser, toggled the mobile menu, and navigated to `/403` to
  confirm the dedicated access-denied view. Prior final validation also
  reported 48 unit tests and 15 integration tests passing.
- **How**: source review plus the exact commands and browser interactions
  above; the final status was not inferred from build output alone.
- **Changed before accepting**: replaced the initial `onSubmit`-only UX with
  preflight UUID validation, added shared Skeleton/EmptyState use, and moved
  route error selection outside the stateful application component.

### 2026-12-20 16:37 IST — Sidebar workflow navigation
- **Generated**: stateful sidebar navigation that changes workflow content,
  updates the URL hash, highlights the active destination, closes mobile
  navigation, and synchronizes browser Back/Forward.
- **Checked**: `npm run lint`, `npm run typecheck`, and
  `npm run build -w apps/web` passed. In the running browser, opening
  Payments and clicking Allocation changed the URL to `#allocation` and the
  panel heading/labels/tab to Allocation.
- **How**: source edit followed by the exact commands and integrated-browser
  interaction above.
- **Changed before accepting**: converted dead anchor navigation into a
  state transition and added popstate/hashchange synchronization rather than
  duplicating separate pages for the same operation panel.

### 2026-12-20 18:22 IST — Final P0 gap closure
- **Generated**: backend allocation population aggregation, admit-card version
  ordering, scanning hub ownership, scanning-to-scoring event consumer and
  durable sheet intake, candidate-safe score linkage, minimized admin DTOs,
  UI error/polling improvements, role-authorization tests, recovery fakes,
  and scaled load runner.
- **Checked**: `npm run lint`, `npm run typecheck`, and `npm run build` passed.
  `npm run test:unit` passed 19 files / 69 tests. Docker integration passed
  7 files / 18 tests. Scenario commands 1, 2, 4, 7 and 10 all passed with seed
  42. `npm run load-test` passed with 20,000 applicants, concurrency 8, seed
  20261220, 185,195.474 applicants/sec, 13.456 ms average, 19.375 ms p95,
  0% errors. Local readiness returned 200 for services 4001-4006, gateway
  4010 and UI 5173. Browser smoke showed a submitted candidate, one payment,
  assigned seat and one admit card.
- **How**: executed the exact commands above and probed each local endpoint and
  the role-based UI. Migrations for hub ownership and sheet intake were applied
  with Prisma migrate deploy; no volumes/databases were reset or removed.
- **Changed before accepting**: allocation now fetches every submitted
  applicant server-side rather than from a 100-row UI page; stale admit-card
  completions remain replaced; scan events enter a scoring-owned inbox/link
  rather than requiring normal-path manual ownership; malformed or
  answer-less sheets stay visible as recoverable intake state without
  fabricated OCR. Admin list DTOs omit unnecessary PII.

### 2026-12-20 17:45 IST — Allocation population and admit-card ordering fixes
- **Generated**: candidate-service PII-minimized allocation population pages;
  allocation-service backend pagination/correlation forwarding and
  `/from-applications`; web capacity-only workflow; latest-version
  admit-card resolution/download checks; transactionally serialized
  completion ordering and focused tests.
- **Checked**: `npm run typecheck`, `npm run lint -- --quiet`, `npm run build`,
  `npx vitest run --project unit services/allocation-service/src
  workers/admit-card-worker/src services/admit-card-service/src` (4 files,
  10 tests), and focused scenarios 2 and 4 (2 files, 2 tests) all passed.
  Invariants 2, 3 and 8 were reviewed for deterministic capacity/accessibility,
  retry, and replaced-card behavior.
- **How**: ran the exact commands above; manually traced allocation calls to
  confirm candidate data is fetched backend-to-backend and admit-card
  completion/download paths to confirm maximum-version checks.
- **Changed before accepting**: added duplicate/incomplete population guards,
  a duplicate-page test beyond 100 applicants, and a replacement-status test
  instead of relying only on version existence. No Prisma schema or migration
  was required.

### 2026-12-20 17:55 IST — Scanning ownership and scoring intake gap closure
- **Generated**: persisted scanning hubs/operator links, route-to-service
  ownership enforcement, operator hub pinning in the web UI, exact
  `scoring.scan-sheets` topology, scanning sheet v1 contract enrichment,
  scoring inbox/link/job persistence, automatic raw-score worker processing,
  migrations, assumptions, and focused integration tests.
- **Checked**: focused integration command
  `npm run test:integration -- tests/integration/scanning/hub-ownership.test.ts
  tests/integration/scoring/sheet-intake.test.ts` passed 2 files / 6 tests.
  `npm run build -w services/scoring-service -w workers/scoring-worker`
  passed, and the web build passed during the combined build attempt.
  Prisma schema generation was attempted but the Windows query-engine rename
  was blocked by `EPERM` while services were active.
- **How**: ran the exact commands above; manually traced scanning ownership
  from route principal through repository, and the broker event through inbox,
  candidate link, durable queued job, worker retry and outbox write.
- **Changed before accepting**: added explicit-mapping authorization instead
  of only hard-coding operator IDs; retained image-only sheets as
  `PENDING_ANSWERS` and did not invent OCR; added restart/duplicate and
  conflicting-link tests. Database migrations were not executed in this
  pass.
  Final verification added `npm run lint -- --quiet` (passed), full workspace
  `npm run typecheck` (passed), affected service/worker/web builds (passed),
  focused integrations (2 files / 6 tests passed), and Prisma validation for
  both schemas (passed; scoring used a non-secret local dummy URL).

### 2026-12-20 18:10 IST — Administrative PII DTO and UI error-state gap closure
- **Generated**: candidate admin list DTOs and ExamAdmin-only applicant detail
  route, response/auth tests, typed browser `ApiError` handling, real job
  polling, hash-route 401/403/404 screens, inline confirmation errors, field
  validation additions, progress accessibility, and OpenAPI/assumption updates.
- **Checked**: `npx vitest run --project unit
  services/candidate-service/src/routes.test.ts` passed 1 file / 8 tests;
  full `npm run typecheck`, `npm run lint -- --quiet`, and `npm run build`
  passed. The Vite server returned HTTP 200 and integrated-browser checks
  displayed `Not found`, `Access denied`, and `Session expired` for unknown,
  `#403`, and `#401` hashes respectively.
- **How**: executed the exact commands above, reviewed the candidate repository
  `select` list and service routes for PII exposure, and navigated the built UI
  in the integrated browser.
- **Changed before accepting**: retained full applicant data only on the
  separate ExamAdmin detail endpoint, changed frontend admin list typings to
  the minimal DTO, and replaced broad 404-by-message catches with status-code
  checks so network and server failures do not become missing-app states.

### 2026-12-20 18:20 IST — Gap-closure batch 4 test and recovery coverage
- **Generated**: deterministic payment fault simulation; allocation pagination,
  exhaustion/concurrency; admit v1/v2 lease recovery; scanning resume/checksum/
  worker-recovery; scoring duplicate/retry; role denial; grouped Vitest
  projects; configurable non-destructive local load test; operations and
  deferred-infrastructure documentation.
- **Checked**: `npm run test:unit` passed 19 files / 69 tests;
  `docker compose run --rm tools npm run test:integration` passed 7 files / 18
  tests; `npm run test:scenarios` passed 4 files / 5 tests;
  `docker compose run --rm tools npm run scenario -- 1 --seed 42 --infra` passed
  3 tests; local Scenario 1 passed 4 tests; `npm run test:load` passed 20,000
  applicants at concurrency 8 with 0 errors; `npm run typecheck`,
  `npm run lint -- --quiet`, and `npm run build` passed.
- **How**: executed the exact commands above, inspected Vitest counts and the
  load JSON, and traced fake repository state across duplicate, expired-lease,
  transient-failure, and out-of-order completion paths. A host integration run
  failed as expected without `PAYMENT_DATABASE_URL`; it was not claimed and was
  replaced by the Compose-network run.
- **Changed before accepting**: fixed a ControlledScheduler test race, a
  stale upload-count assertion, and a lint-unused type; separated the
  infrastructure Scenario 1 into its own Vitest project so host scenario runs
  remain non-destructive and environment-independent. No process kill or
  destructive Compose/database command was used. AI output was not accepted
  solely from source generation.

### 2026-12-20 20:35 IST — Submission documentation and repository audit
- **Generated**: root README, one-command local start script, concise
  three-minute walkthrough, refreshed solution/matrix/operations/evidence,
  route coverage additions to OpenAPI, and current event-catalogue wording.
- **Checked**: audited `git status`, diff statistics, commit history, remote,
  migrations, scripts, service route mounts, existing tests, operations
  evidence and required documentation. `node --check
  scripts/start-local.mjs` and `git diff --check` were used for the generated
  operational artifacts. No feature implementation or deployment was added.
- **How**: direct repository inspection and targeted commands; evidence copied
  only from recorded test/build outputs, not inferred. GitHub remote identity
  was inspected with `git remote -v`; nothing was pushed.
- **Changed before accepting**: corrected stale “not implemented/deferred”
  statements, replaced the outdated 39,400/sec load number with the latest
  185,195.474 applicants/sec run, and explicitly retained OCR, process-kill
  and 9-lakh limitations rather than presenting the repository as complete
  beyond tested scope.
