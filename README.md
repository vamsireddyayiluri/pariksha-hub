# ParikshaHub

Local distributed examination-management platform for the assessment's five
priority scenarios: payment, allocation, admit cards, scanning, and revised-key
re-scoring. The UI contains four role workspaces: Candidate, Examination
Administrator, Scanning Operator, and Evaluation Administrator.

**Deployment status: Not deployed.** This repository is demonstrated entirely
against local Docker Compose services.

## Prerequisites

- Node.js 20+
- npm
- Docker Desktop with Compose

## Fresh-clone local setup

```powershell
Copy-Item .env.example .env
npm install
npm run start:local
```

`start:local` starts infrastructure, applies additive Prisma migrations through
the Compose tools container, and launches all services, workers, simulators,
and the web application. Open `http://localhost:5173`.

PostgreSQL uses host port `55432` by default because port `5432` is commonly
occupied by a host PostgreSQL installation. RabbitMQ uses `5672/15672`, MinIO
uses `9000/9001`, and the web/API ports are `5173` and `4001-4010`.

## Demo roles

Authentication is explicit **local demo-header authentication**, not a
production identity provider. It is blocked when `NODE_ENV=production`.

Use the role selector in the UI:

| Workspace | Demo role | Demo identity |
|---|---|---|
| Candidate Portal | `Candidate` | Generated UUID stored locally; “Generate ID” creates another |
| Examination Administration | `ExamAdmin` | `demo-examadmin` |
| Scanning Hub | `ScanOperator` | `demo-scanoperator` (bound to an owned hub) |
| Evaluation Administration | `EvalAdmin` | `demo-evaladmin` |

The browser sends `x-demo-role` and `x-demo-user-id`. API authorization is
also enforced server-side.

## Hosted demo deployment

The default assessment deliverable remains local-only. If you want a temporary
Vercel + Render demo with synthetic data, follow
[docs/deployment.md](./docs/deployment.md). It deploys the frontend, seven HTTP
processes, four workers, PostgreSQL, RabbitMQ, and S3-compatible object
storage. It does **not** make the trusted demo-header authentication suitable
for production.

## Useful commands

```powershell
npm run dev
npm run lint
npm run typecheck
npm run build
npm run test
npm run test:unit
docker compose run --rm tools npm run test:integration
npm run test:scenarios
npm run scenario -- 1 --seed 42
npm run scenario -- 2 --seed 42
npm run scenario -- 4 --seed 42
npm run scenario -- 7 --seed 42
npm run scenario -- 10 --seed 42
npm run load-test
```

Workers are independently scalable. For local examples:

```powershell
npm run dev -w workers/allocation-worker
npm run dev -w workers/admit-card-worker
npm run dev -w workers/scanning-worker
npm run dev -w workers/scoring-worker
```

Run another worker command in a separate terminal, with unique worker IDs where
supported, to observe lease sharing and duplicate-safe work claims.

## Concise walkthrough

See [docs/demo-walkthrough.md](./docs/demo-walkthrough.md) for a three-minute
local demonstration.

## Documentation

- [Solution and evidence](./docs/solution.md)
- [Implementation matrix](./docs/implementation-matrix.md)
- [Operations and measured load](./docs/operations.md)
- [OpenAPI](./docs/openapi.yaml)
- [Event catalogue](./docs/events.md)
- [Assumptions](./docs/assumptions.md)
- [AI usage log](./docs/ai/usage-log.md)
- [Deferred infrastructure checks](./docs/deferred-infrastructure-tests.md)
- [Hosted demo deployment](./docs/deployment.md)
- [ADR index](./docs/adr)

## Walkthrough video

`Not recorded for this submission snapshot.` Replace this line with the local
recording link if the assessment package includes one.

## Important limitations

- No public deployment or live URL.
- Scanned images without OCR answers remain `PENDING_ANSWERS`; no OCR marks are
  invented.
- The load result is a 20,000-applicant local scaled-down run, not evidence of
  nine-lakh production capacity.
- Recovery tests exercise deterministic retry, lease, redelivery and state
  restoration; they are not claims of real OS process-kill evidence.
