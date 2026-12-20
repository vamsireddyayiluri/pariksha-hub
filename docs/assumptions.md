# Assumptions Log

Every assumption made because the brief leaves a question open goes here —
one row per question, added via `/assume` or by hand. Never leave a judgement
call undocumented: an honest, explained assumption is worth more than a silent
guess.

## Template

| Field | Meaning |
|---|---|
| ID | Short stable ID, e.g. `A-001` |
| Question | The open question, in one sentence |
| Options | The realistic choices considered |
| Decision | What was decided |
| Reason | Why, in 1–3 sentences |
| Affected scenarios | Scenario numbers this decision changes the behaviour of |

```
### A-XXX: <question>
- **Options**: <option 1> / <option 2> / ...
- **Decision**: <TBD | the decision>
- **Reason**: <TBD | the reasoning>
- **Affected scenarios**: <list, or "none yet">
```

## Open questions (pre-listed, status TBD until resolved)

### A-001: Normalisation population — present candidates only, or all registered?
- **Options**: normalise over candidates who sat the shift / normalise over
  all registered candidates for the shift (including absentees).
- **Decision**: Normalise over candidates with scored sheets for that run.
- **Reason**: Absentees and sheets still awaiting review have no raw score to
  include. The run records its exact scored-candidate population so it can be
  audited and reproduced.
- **Affected scenarios**: 2, 10, 14, 15, 18

### A-002: When must scoring wait for unreadable-sheet (human review) completion?
- **Options**: never wait, publish partial results / wait only for the
  sheets actually under review before publishing their shift / always wait
  for all review queues platform-wide.
- **Decision**: TBD
- **Reason**: TBD
- **Affected scenarios**: 8, 6, 12

### A-003: Mark for a dropped question on a blank answer
- **Options**: blank still gets the dropped-question bonus mark / blank stays
  at 0 regardless of the question being dropped.
- **Decision**: A dropped question awards +1 to every candidate, including
  candidates who left it blank.
- **Reason**: The brief says everyone gets the mark when a question is
  dropped; the blank-answer rule applies only while the question remains
  valid.
- **Affected scenarios**: 10

### A-004: Rounding policy beyond the stated 2-decimal normalisation round
- **Options**: round-half-up / round-half-to-even (banker's rounding) /
  truncate; and whether intermediate values (mean, SD) are rounded before the
  final formula or only the final result is rounded.
- **Decision**: Store and calculate marks/statistics as PostgreSQL `numeric`;
  do not round intermediate values; round only the final normalised mark to
  2 decimal places using round-half-up.
- **Reason**: This preserves precision through scoring and normalisation.
  Half-up is explicit and reproducible; record the rounding policy with each
  normalisation version.
- **Affected scenarios**: 2, 10, 14, 18

### A-005: Full-tie fallback after normalised marks, fewer wrong answers, and date of birth all match
- **Options**: stable fallback by application ID / stable fallback by
  candidate ID / explicitly declare a shared rank.
- **Decision**: Break any remaining full tie by ascending candidate ID.
- **Reason**: Candidate ID is stable and gives deterministic ordering without
  introducing a new preference not present in the brief.
- **Affected scenarios**: 2, 18

### A-006: Precedence when the payment gateway's callback and status query disagree
- **Options**: callback wins / status query wins / most-recent-timestamp wins
  / require agreement and flag for manual reconciliation otherwise.
- **Decision**: The status-query response is authoritative when callback and
  query disagree; persist the disagreement for reconciliation/audit.
- **Reason**: This is the requested default for Scenario 1 and makes
  reconciliation deterministic. A callback alone must not override a
  conflicting query result.
- **Affected scenarios**: 1

### A-007: How accessibility seats are reserved during allocation
- **Options**: reserve a fixed percentage of ground-floor/scribe seats per
  centre upfront / allocate accessibility candidates first, then fill the
  remainder / dynamic reservation sized from registered accessibility demand.
- **Decision**: Model one ground-floor accessibility pool per centre, with
  its capacity supplied by that centre's configured seat inventory. Allocate
  eligible candidates first; release unused pool seats only after that
  allocation pass.
- **Reason**: This follows the requested per-centre pool without inventing a
  percentage or capacity. Releasing unused seats avoids stranding capacity
  while preserving accessibility priority.
- **Affected scenarios**: 2, 3

### A-008: How fee waivers are verified and recorded
- **Options**: self-declared flag taken at face value for this build /
  simulated eligibility check against a mock registry / manual admin
  approval step recorded as an event.
- **Decision**: Require an explicit admin-approved waiver record owned by
  the candidate domain and announce it as an event. A confirmed waiver skips
  gateway payment creation.
- **Reason**: This avoids trusting self-declaration and avoids inventing an
  external eligibility registry. The payment service consumes the approval
  event and never reads candidate tables.
- **Affected scenarios**: 1

### A-009: Behaviour of a late gateway callback that arrives after its payment was already refunded (objection path)
- **Options**: late callback is a no-op once the paired refund is recorded /
  late callback re-opens the payment for manual review / reject and log as an
  anomaly without changing state.
- **Decision**: TBD
- **Reason**: TBD
- **Affected scenarios**: 1, 9

### A-010: Which standard-deviation definition is used for normalisation?
- **Options**: population standard deviation / sample standard deviation.
- **Decision**: Use population standard deviation for the exact scored-candidate population recorded by each normalisation run.
- **Reason**: The complete scored population is available to the run, so a sample estimate is unnecessary. Population statistics also make the calculation deterministic from the versioned run inputs.
- **Affected scenarios**: 10, 14, 18

### A-011: How is a shift normalised when every scored candidate has the same raw mark?
- **Options**: reject the run / assign the overall mean to every candidate in the zero-variance shift / assign the raw mark unchanged.
- **Decision**: Assign the overall mean to every candidate in that shift.
- **Reason**: The formula's division by a zero shift standard deviation is undefined. Mapping the zero-deviation group to the overall mean avoids an unbounded or invented z-score and preserves a finite, deterministic result.
- **Affected scenarios**: 10, 14, 18

### A-012: How are scanning-hub payload chunks interpreted after upload?
- **Options**: opaque binary stream with a separate parser / NDJSON records
  carrying one sheet image per line / a fixed binary container format.
- **Decision**: The assembled upload is NDJSON; each line carries a candidate
  UUID, SHA-256 content hash and base64-encoded sheet image.
- **Reason**: It keeps resumable chunk boundaries independent of sheet
  boundaries, permits streaming validation, and avoids a new binary format or
  dependency for the local implementation.
- **Affected scenarios**: 7, 8, 16

### A-013: What content is used for the locally generated admit card?
- **Options**: a full visual PDF template with third-party rendering / a valid
  deterministic PDF with the required candidate and verification fields.
- **Decision**: Generate a deterministic valid PDF containing the supplied
  candidate, centre, shift and verification-token fields, without a photo
  renderer or new PDF dependency.
- **Reason**: The required failure-recovery and idempotency behavior can be
  implemented and audited without making document rendering a new infrastructure
  dependency.
- **Affected scenarios**: 4, 5, 6, 8

### A-014: When does a revised answer key become authoritative?
- **Options**: promote immediately when the revision is accepted / promote
  only after every affected sheet is re-scored and normalized / never promote
  automatically.
- **Decision**: A revised key is stored as `PROVISIONAL` until its rescore job
  completes; completion atomically supersedes the old key and promotes the
  new one to `FINAL`.
- **Reason**: This prevents a failure halfway through re-scoring from exposing
  a new authoritative key against a partially updated population.
- **Affected scenarios**: 10, 11, 12, 14

### A-015: How does scanned-image input become machine-readable answers?
- **Options**: implement OCR in this batch / require an external OCR producer /
  accept optional extracted answers in the scanning manifest and quarantine
  image-only sheets until OCR supplies them.
- **Decision**: Scanning events carry optional deterministic answers. Image-only
  sheets are durably retained as `PENDING_ANSWERS`; no answer is fabricated.
  Once OCR answers are supplied, the normal scoring job can be queued.
- **Reason**: OCR is a separate workload and dependency. Retaining a recoverable
  intake record closes the event-delivery gap without falsely claiming image
  decoding exists.
- **Affected scenarios**: 7, 8, 10, 16

### A-016: How are scanning operators bound to hubs?
- **Options**: one local hub named after the demo user / a separate persisted
  operator-hub mapping / either convention.
- **Decision**: `hubId === operator userId` is auto-provisioned for the demo;
  persisted operator-hub links also authorize explicitly mapped hubs.
- **Reason**: This keeps local identity simple while retaining a real ownership
  table for non-demo mappings.
- **Affected scenarios**: 7

### A-017: Which applicant fields belong in administrative list responses?
- **Options**: return the full applicant record / return only fields displayed
  or filtered by the current admin screens / fetch detail per row.
- **Decision**: Applicant and waiver list endpoints return a minimal DTO containing
  identity, application/waiver status, district preferences and accessibility
  flags. Full personal data is available only from the separate ExamAdmin detail
  endpoint when a future workflow genuinely needs it.
- **Reason**: This avoids routine PII exposure while retaining the fields needed
  for current admin filtering and review without forcing per-row detail calls.
- **Affected scenarios**: 2, 3, 4, 10

### A-018: Which security mode is used for the optional hosted walkthrough?
- **Options**: keep the project local-only / implement real authentication
  before hosting / host a temporary demo with trusted role headers and
  synthetic data.
- **Decision**: Use a temporary demo deployment with trusted role headers,
  `NODE_ENV=development`, and synthetic data only. The production guard remains
  unchanged.
- **Reason**: The implementation is intentionally a local assessment build and
  does not contain a production identity provider. Hosting the demo improves
  review access without falsely presenting demo authorization as production
  security.
- **Affected scenarios**: none yet
