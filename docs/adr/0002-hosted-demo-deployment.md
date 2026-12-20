# ADR-0002: Vercel frontend and Render hosted demo

## Context
The assessment is local-first and does not require a public deployment. A
temporary hosted demo is nevertheless useful for walkthroughs and review, but
the application consists of six APIs, four workers, one simulator, PostgreSQL,
RabbitMQ, and object storage. The current security model is trusted local demo
headers rather than production identity.

## Decision
Use Vercel for the static React bundle, Render Web Services for the HTTP
processes, Render Background Workers for durable processors, Render PostgreSQL
for the six service schemas, CloudAMQP for RabbitMQ, and an S3-compatible object
store for sheets and admit cards. Keep the hosted deployment explicitly
temporary and demo-only with synthetic data. Add support for Render's injected
`PORT`, but retain the guard that rejects trusted demo authentication when an
API is configured as production.

## Alternatives considered
- Combine every API and worker into one Render process: rejected because it
  creates one port-routing target, prevents independent failure/restart, and
  hides the service boundaries.
- Deploy all services with a single Docker Compose host: rejected because it
  requires VPS/container management, backups, TLS, and broker/storage
  operations not needed for a temporary demo.
- Treat the hosted demo as production: rejected because real authentication,
  payment processing, CORS restrictions, monitoring, backups, and security
  review are not implemented.

## Consequences
The repository can bind correctly on Render and the payment simulator can emit
non-localhost checkout links. Deployment still requires eleven separately
running processes and three managed dependencies. The demo must remain
restricted to trusted reviewers and synthetic data until production
authentication and infrastructure controls are implemented.

