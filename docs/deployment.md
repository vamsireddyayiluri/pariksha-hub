# Hosted Demo Deployment

This is the deployment runbook for the currently implemented Vercel + Render
demo. It is not a production deployment.

> The API uses trusted `x-demo-role` headers. Anyone with a deployed API URL can
> impersonate an allowed demo role. Share the demo only with trusted reviewers,
> use synthetic data, and do not enter personal data or real payment details.
> Real authentication is required before a public production release.

## 1. What must be deployed

| Runtime | Render type | Start command |
|---|---|---|
| Candidate API | Web Service | `npm start -w services/candidate-service` |
| Payment API | Web Service | `npm start -w services/payment-service` |
| Allocation API | Web Service | `npm start -w services/allocation-service` |
| Admit-card API | Web Service | `npm start -w services/admit-card-service` |
| Scanning API | Web Service | `npm start -w services/scanning-service` |
| Scoring API | Web Service | `npm start -w services/scoring-service` |
| Payment gateway simulator | Web Service | `npm start -w simulators/payment-gateway` |
| Allocation worker | Background Worker | `npm start -w workers/allocation-worker` |
| Admit-card worker | Background Worker | `npm start -w workers/admit-card-worker` |
| Scanning worker | Background Worker | `npm start -w workers/scanning-worker` |
| Scoring worker | Background Worker | `npm start -w workers/scoring-worker` |
| React UI | Vercel | `npm run build -w apps/web` |

The managed dependencies are PostgreSQL, RabbitMQ, and S3-compatible object
storage. Redis is present for local development but is not currently required
by the application paths implemented in this repository.

## 2. Choose and create managed infrastructure

Use these providers for the demo:

1. **Render PostgreSQL** for one database. The six Prisma schemas remain
   logically separate inside that database.
2. **CloudAMQP** for RabbitMQ. Copy its TLS `amqps://` URL.
3. **Cloudflare R2, AWS S3, or another S3-compatible service** for the
   `sheets` and `admit-cards` buckets.

For R2, record:

- S3 endpoint hostname, without `https://`
- port `443`
- access key ID
- secret access key
- the two bucket names

The code expects bucket-level S3-compatible credentials with list, read, write,
and create-bucket permissions. Creating both buckets manually is recommended.

## 3. Push the repository

Commit the deployment changes and push the branch you want Vercel and Render to
build. Do not include `.env` or provider credentials.

The root build command for each Render Node service is:

```text
npm ci --include=dev && npm run db:generate -w packages/database && npm run build
```

Render automatically injects `PORT`; all six APIs and the payment simulator now
prefer that value when it is present.

## 4. Create the PostgreSQL schemas

Run migrations before starting the APIs or workers. From the repository root,
set all six database variables to the same managed PostgreSQL connection URL
and run:

```powershell
$env:CANDIDATE_DATABASE_URL = "<connection-url>"
$env:PAYMENT_DATABASE_URL = "<connection-url>"
$env:ALLOCATION_DATABASE_URL = "<connection-url>"
$env:ADMIT_CARD_DATABASE_URL = "<connection-url>"
$env:SCANNING_DATABASE_URL = "<connection-url>"
$env:SCORING_DATABASE_URL = "<connection-url>"
npm run db:migrate
```

If the Render database requires `?sslmode=require`, include it in the URL. Keep
the command output as deployment evidence. Re-run migrations once, from a
single place, for later schema changes; do not run them from every service
replica.

## 5. Deploy the seven Render web services

Create each service from the same Git repository and branch. Use these common
settings:

- Runtime: Node
- Build command:
  `npm ci --include=dev && npm run db:generate -w packages/database && npm run build`
- Health check path: `/health`
- Region: choose one region and use the same region for every service
- Auto deploy: enabled for the deployment branch

Use the start commands from the table in section 1.

Add these variables to every API service:

```text
NODE_ENV=development
LOG_LEVEL=info
DEMO_AUTH_ENABLED=true
RABBITMQ_URL=<amqps-url>
```

`NODE_ENV=development` is a temporary hosted-demo setting because the
application deliberately refuses trusted demo headers in production. Do not use
this configuration with real personal or financial data.

Then add service-specific variables.

### Candidate API

```text
CANDIDATE_DATABASE_URL=<postgres-url>
```

### Payment API

```text
PAYMENT_DATABASE_URL=<postgres-url>
PAYMENT_GATEWAY_URL=<payment-gateway-public-url>
PAYMENT_GATEWAY_CALLBACK_URL=<payment-api-public-url>/payments/gateway/callback
PAYMENT_GATEWAY_TIMEOUT_MS=5000
```

### Allocation API

```text
ALLOCATION_DATABASE_URL=<postgres-url>
CANDIDATE_SERVICE_URL=<candidate-api-public-url>
CANDIDATE_SERVICE_TIMEOUT_MS=10000
```

### Admit-card API

```text
ADMIT_CARD_DATABASE_URL=<postgres-url>
MINIO_ENDPOINT=<s3-endpoint-hostname>
MINIO_PORT=443
MINIO_USE_SSL=true
MINIO_ACCESS_KEY=<s3-access-key>
MINIO_SECRET_KEY=<s3-secret-key>
MINIO_BUCKET_ADMIT_CARDS=admit-cards
```

### Scanning API

```text
SCANNING_DATABASE_URL=<postgres-url>
MINIO_ENDPOINT=<s3-endpoint-hostname>
MINIO_PORT=443
MINIO_USE_SSL=true
MINIO_ACCESS_KEY=<s3-access-key>
MINIO_SECRET_KEY=<s3-secret-key>
SCANNING_BUCKET=sheets
```

### Scoring API

```text
SCORING_DATABASE_URL=<postgres-url>
```

### Payment gateway simulator

The simulator does not need a database or RabbitMQ.

```text
NODE_ENV=development
LOG_LEVEL=info
PAYMENT_GATEWAY_PUBLIC_URL=<payment-gateway-public-url>
PAYMENT_GATEWAY_CREATE_RESPONSE_DELAY_MS=0
PAYMENT_GATEWAY_CREATE_TIMEOUT_MS=5000
PAYMENT_GATEWAY_CALLBACK_DELAY_MS=0
PAYMENT_GATEWAY_DUPLICATE_CALLBACK=false
PAYMENT_GATEWAY_DUPLICATE_DELAY_MS=3600000
PAYMENT_GATEWAY_CALLBACK_STATUS=SUCCEEDED
PAYMENT_GATEWAY_QUERY_STATUS=SUCCEEDED
```

After creating the simulator, copy its public URL into the payment API
variables. Render normally gives a service a `https://<name>.onrender.com`
hostname.

## 6. Verify the Render APIs

Open each service's health URL:

```text
https://<service>.onrender.com/health
https://<service>.onrender.com/ready
```

`/health` must return HTTP 200. `/ready` checks the service-owned PostgreSQL
connection. RabbitMQ is required during service startup; the admit-card and
scanning services also create/check their configured storage buckets during
startup. Stop if a service cannot start or its readiness endpoint reports 503;
do not deploy the frontend over a partially healthy backend.

## 7. Deploy the four Render background workers

Create each worker as a Background Worker with the same repository, region,
and build command used above. Use the worker start command from section 1.

Add the matching database URL and:

```text
NODE_ENV=production
LOG_LEVEL=info
```

Add these variables by worker:

### Allocation worker

```text
ALLOCATION_DATABASE_URL=<postgres-url>
ALLOCATION_JOB_LEASE_MS=30000
ALLOCATION_JOB_MAX_ATTEMPTS=8
```

### Admit-card worker

```text
ADMIT_CARD_DATABASE_URL=<postgres-url>
ADMIT_CARD_WORKER_QUEUE=ALL
ADMIT_CARD_JOB_LEASE_MS=30000
ADMIT_CARD_JOB_MAX_ATTEMPTS=8
MINIO_ENDPOINT=<s3-endpoint-hostname>
MINIO_PORT=443
MINIO_USE_SSL=true
MINIO_ACCESS_KEY=<s3-access-key>
MINIO_SECRET_KEY=<s3-secret-key>
```

### Scanning worker

```text
SCANNING_DATABASE_URL=<postgres-url>
SCANNING_WORKER_LEASE_MS=300000
SCANNING_WORKER_POLL_MS=1000
SCANNING_WORKER_MAX_ATTEMPTS=5
MINIO_ENDPOINT=<s3-endpoint-hostname>
MINIO_PORT=443
MINIO_USE_SSL=true
MINIO_ACCESS_KEY=<s3-access-key>
MINIO_SECRET_KEY=<s3-secret-key>
SCANNING_BUCKET=sheets
```

### Scoring worker

```text
SCORING_DATABASE_URL=<postgres-url>
SCORING_WORKER_POLL_MS=250
SCORING_WORKER_LEASE_MS=60000
SCORING_WORKER_BATCH_SIZE=250
```

## 8. Deploy the Vercel frontend

In Vercel:

1. Import the same Git repository.
2. Set the project Root Directory to `apps/web`.
3. Select Vite as the framework.
4. Use `npm run build` as the build command and `dist` as the output directory.
5. Add these build-time variables:

```text
VITE_CANDIDATE_SERVICE_URL=<candidate-api-public-url>
VITE_PAYMENT_SERVICE_URL=<payment-api-public-url>
VITE_ALLOCATION_SERVICE_URL=<allocation-api-public-url>
VITE_ADMIT_CARD_SERVICE_URL=<admit-card-api-public-url>
VITE_SCANNING_SERVICE_URL=<scanning-api-public-url>
VITE_SCORING_SERVICE_URL=<scoring-api-public-url>
```

6. Deploy.

Vite embeds `VITE_*` values during the build. Redeploy the frontend after any
Render URL changes.

## 9. End-to-end smoke test

Use synthetic data only.

1. Open the Vercel URL and select Candidate.
2. Generate a candidate ID and submit an application.
3. Switch to Examination Administration and approve a fee waiver, or create a
   payment through the simulator.
4. Create and wait for an allocation job.
5. Create and wait for an admit-card job.
6. Download and verify the generated card URL.
7. Upload a small synthetic scanning chunk.
8. Confirm the scoring intake or `PENDING_ANSWERS` state is visible.

The local scenario commands remain the fastest regression checks:

```powershell
npm run scenario -- 1 --seed 42
npm run scenario -- 2 --seed 42
npm run scenario -- 4 --seed 42
npm run scenario -- 7 --seed 42
npm run scenario -- 10 --seed 42
```

## 10. Deployment limitations

- Demo authentication is intentionally not production authentication.
- Render services may sleep on low-cost plans; sleeping payment or worker
  services can delay callbacks and jobs. Use always-on plans for a stable demo.
- RabbitMQ and object storage are external dependencies and need monitoring.
- The current CORS middleware allows all origins.
- The payment gateway is a simulator; no real payment is processed.
- There is no OCR service, real notification delivery, result publication,
  domain/TLS policy, automated backups, alerting, or infrastructure as code.
- Vercel + Render deployment is not evidence of 9-lakh-applicant capacity.

