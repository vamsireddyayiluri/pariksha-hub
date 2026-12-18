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
- **Decision**: TBD
- **Reason**: TBD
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
- **Decision**: TBD
- **Reason**: TBD
- **Affected scenarios**: 10

### A-004: Rounding policy beyond the stated 2-decimal normalisation round
- **Options**: round-half-up / round-half-to-even (banker's rounding) /
  truncate; and whether intermediate values (mean, SD) are rounded before the
  final formula or only the final result is rounded.
- **Decision**: TBD
- **Reason**: TBD
- **Affected scenarios**: 2, 10, 14, 18

### A-005: Full-tie fallback after normalised marks, fewer wrong answers, and date of birth all match
- **Options**: stable fallback by application ID / stable fallback by
  candidate ID / explicitly declare a shared rank.
- **Decision**: TBD
- **Reason**: TBD
- **Affected scenarios**: 2, 18

### A-006: Precedence when the payment gateway's callback and status query disagree
- **Options**: callback wins / status query wins / most-recent-timestamp wins
  / require agreement and flag for manual reconciliation otherwise.
- **Decision**: TBD
- **Reason**: TBD
- **Affected scenarios**: 1

### A-007: How accessibility seats are reserved during allocation
- **Options**: reserve a fixed percentage of ground-floor/scribe seats per
  centre upfront / allocate accessibility candidates first, then fill the
  remainder / dynamic reservation sized from registered accessibility demand.
- **Decision**: TBD
- **Reason**: TBD
- **Affected scenarios**: 2, 3

### A-008: How fee waivers are verified and recorded
- **Options**: self-declared flag taken at face value for this build /
  simulated eligibility check against a mock registry / manual admin
  approval step recorded as an event.
- **Decision**: TBD
- **Reason**: TBD
- **Affected scenarios**: 1

### A-009: Behaviour of a late gateway callback that arrives after its payment was already refunded (objection path)
- **Options**: late callback is a no-op once the paired refund is recorded /
  late callback re-opens the payment for manual review / reject and log as an
  anomaly without changing state.
- **Decision**: TBD
- **Reason**: TBD
- **Affected scenarios**: 1, 9
