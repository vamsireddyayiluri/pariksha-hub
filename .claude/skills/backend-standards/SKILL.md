---
name: backend-standards
description: Use when writing or reviewing Node/Express/TypeScript service code in services/* or workers/* for ParikshaHub — routes, services, repositories, validation, error handling, or logging.
---

# Backend Standards

## Rules
1. TypeScript strict mode everywhere; `any` is forbidden. If a type is
   genuinely unknown, use `unknown` and narrow it.
2. Layer every service as **route → service → repository**. Routes only
   parse/validate input and shape the response; business logic lives in the
   service layer; the repository layer is the only place that touches
   Prisma/SQL.
3. Validate every inbound request body, query, and params with a **zod**
   schema at the route boundary. Reject invalid input before it reaches the
   service layer.
4. Throw **typed error classes** (e.g. `NotFoundError`, `ConflictError`,
   `ValidationError`) from the service layer; a single error-handling
   middleware maps them to HTTP status + response envelope. Never throw a
   bare `Error` or string from business logic.
5. Every response uses the same **envelope shape**: `{ data, error, meta }`
   (only one of `data`/`error` populated). Never return ad hoc shapes per
   route.
6. Log with structured JSON logging, and attach the request's
   **correlation ID** to every log line and outbound call in that request's
   lifecycle.
7. Validate environment variables at startup (e.g. with zod) and fail fast
   with a clear message if one is missing or malformed. Never read
   `process.env` ad hoc deep in business logic.
8. Implement **graceful shutdown**: on SIGTERM, stop accepting new work,
   finish in-flight requests/jobs, close DB/broker connections, then exit.
9. Use **dependency injection** (constructor or factory params) for the
   clock, RNG, DB client, and broker client so tests can substitute fakes.
   Never call `Date.now()`, `Math.random()`, or import a singleton client
   directly from business logic.
10. Never silently swallow an error (`catch {}` or `catch (e) {}` with no
    rethrow/log). Every catch either handles the error meaningfully, logs
    and rethrows, or is a deliberate, commented no-op with a stated reason.

## Example — correct: validated route, typed error, DI'd clock
```ts
router.post('/applications', validate(createApplicationSchema), async (req, res, next) => {
  try {
    const result = await applicationService.create(req.body, { correlationId: req.correlationId });
    res.json({ data: result, error: null, meta: {} });
  } catch (err) {
    next(err); // mapped by the shared error middleware
  }
});

class ApplicationService {
  constructor(private repo: ApplicationRepository, private clock: Clock) {}
  async create(input: CreateApplicationInput) {
    if (await this.repo.existsForApplicant(input.applicantId)) {
      throw new ConflictError('Applicant already has an application');
    }
    return this.repo.create({ ...input, createdAt: this.clock.now() });
  }
}
```

## Example — don't: unvalidated input, swallowed error, direct Date.now()
```ts
router.post('/applications', async (req, res) => {
  try {
    const app = await db.application.create({ data: { ...req.body, createdAt: new Date() } });
    res.json(app);
  } catch (e) {
    console.log('oops'); // swallowed — caller gets no response, no status code
  }
});
```
