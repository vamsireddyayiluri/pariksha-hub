# Domain Brief — ParikshaHub (condensed from the Algohire take-home brief)

Load this on demand for full fidelity on requirements, facts and scenarios.
`CLAUDE.md` has the condensed invariants/scenarios list for everyday use.

## Overrides from the hiring email (supersede the brief below)
- Working window: **Saturday 19 Dec, 10:00 IST → Sunday 20 Dec, 17:00 IST**
  (the brief's own dates of 5–6 Dec 2026 are the original assessment template
  and do not apply to this run).
- **No deployment or live URL is needed.** Write "Not deployed" anywhere the
  brief or templates ask for a live URL.
- Build **scaled-down** (not 9 lakh applicants end-to-end) and report **real**
  load-test numbers from that scaled run — never invented numbers.
- Record the walkthrough video from the **local** run, not a deployed one.
- For every open question the brief leaves open, **assume and document** the
  assumption in `docs/assumptions.md` rather than blocking on it.

## Premise
Treat this as a hackathon judged on how the core is engineered, not the
screens. The brief is deliberately incomplete — it gives facts, constraints
and conflicting stakeholder opinions, not requirements. Working out the
requirements and resolving disagreements is part of the job. Nobody finishes
everything; an honest, well-reasoned minimum beats an ambitious broken build.

## Story
The Saptagiri State Recruitment Board fills ~3,200 posts/year via one written
exam. ~9 lakh applicants, 3 shifts over 2 days, 450 centres in 30 districts,
paper sheets scanned and scored afterwards. Last year: double-charged fees,
overfilled centres, admit cards with stale photos, a revised key applied to
only two of three shifts (results withdrawn), a 3-hour result-site outage,
duplicate/missing SMS. ParikshaHub must not repeat any of this.

## Stakeholder quotes
- **Board chairman**: "A published result must never be wrong, and it must go
  live at the exact minute we announce, for everyone at once. If we ever have
  to correct one, every change must be visible and explained."
- **Controller of examinations**: "No centre can ever get more candidates than
  it has seats. Candidates with a disability need ground-floor seats, and
  some need a scribe. The allocation must be fair, and if we run it again on
  the same data we must get exactly the same result. Sometimes a centre
  cancels three days before the exam."
- **Finance**: "The payment gateway times out and sends the same callback
  twice. Each applicant pays the exam fee once. Objections to the answer key
  cost ₹100 per question, refunded if upheld, exactly once."
- **Scanning agency**: "30 district hubs upload ~2 lakh sheet images a night,
  over poor networks. Uploads break halfway. Sometimes a hub uploads the same
  batch twice. Some sheets cannot be read by machine and need a person."
- **Subject experts**: "We publish a provisional key, take objections, then
  publish a revised key. Sometimes a question has two correct answers.
  Sometimes we drop a question, and then everyone gets the mark for it."
- **IT cell**: "20 lakh visitors in the first hour on result day. SMS vendor
  accepts 100 messages/sec and silently drops ~2%. WhatsApp is more reliable
  but costs more, and its delivery receipts arrive late."
- **Recruiting departments**: "We need the list of selected candidates for our
  posts, and we need to know at once if a selection changes, even if our
  server was down when it did."
- **Candidate helpdesk**: "Candidates call asking where their admit card is,
  and why their marks changed between provisional and final result."

Some of these pull against each other (e.g. "never wrong" vs "corrections
must be visible" vs real-world revised keys) and some leave questions open —
record where, and what was decided, in `docs/assumptions.md`.

## Facts and constraints
- **Scale**: ~9 lakh applicants, 450 centres (200–1,200 seats each), 30
  districts, 3 shifts over 2 days.
- **Fee**: ₹500, full waiver for eligible applicants. Gateway confirms by
  callback *and* by status query; the two do not always agree.
- **Allocation**: 3 district preferences per applicant. Seats allocated by
  district preference, then by application time. Accessibility needs must be
  met.
- **Admit cards**: one PDF per candidate — photo, centre, shift, a
  publicly-checkable QR code. ~9 lakh downloads expected in 48h after release.
- **Paper**: 150 questions/shift, different paper per shift. Correct +1, wrong
  −0.25, blank 0. Dropped question → everyone gets +1. Multi-correct question
  accepts any correct option.
- **Normalisation**: `normalised = (raw − shift mean) ÷ shift SD × overall SD
  + overall mean`, rounded to 2 decimal places.
- **Merit**: ranked by normalised marks; ties broken by fewer wrong answers,
  then earlier date of birth.
- **Result day**: ~20 lakh lookups in the first hour; ~9 lakh notifications
  within 30 minutes of publication.
- **Departments**: ~40 recruiting departments, each gets signed notifications
  for its posts.

## Invariants
See `CLAUDE.md` for the numbered, verbatim list (1–10). They must hold under
any concurrency, retry, restart or reordering, and reviewers will try to break
them.

## Scenarios
See `CLAUDE.md` for the one-line, numbered list (1–18); each must be covered
by an automated test and runnable live via the scenario runner on demand.

## Architecture requirements
- Services own their data and talk only through events on a broker; no
  service reads another's database.
- Bulk/slow work (allocation, admit card generation, scan ingestion, scoring,
  notifications) runs in queue-fed workers; each worker kind scales
  independently, retries with back-off, has a DLQ.
- Urgent work (e.g. a reissued admit card) must not queue behind bulk runs.
- Back-pressure: when a downstream/vendor slows, work waits safely instead of
  being lost or flooding it.
- A service's state and the events it announces must never disagree, even if
  it crashes between the two (→ transactional outbox).
- Consumers cope with messages arriving twice, late, out of order, or in an
  older/newer shape.
- Long-running cross-service flows (revised key → re-score → re-normalise →
  republish) are event-coordinated with a clear failure story per step.
- Files (sheet images, admit cards) live in object storage, not the database.
- Read models serving admit card status, result lookups, QR checks are
  rebuildable from history and stay up when the services behind them are down.
- Answer keys and normalisation parameters are versioned data, not code.
- Time is injectable so publication minute and deadlines are testable without
  waiting.
- Every request/job/event is traceable across services from a single ID.

## Environment (reviewer expectations — still relevant even without deployment)
- Fresh clone → whole platform (every service, worker, store, broker, object
  store, simulators, demo data) running with one command.
- Any worker can be run multiple times, or stopped/killed/restarted alone,
  while the rest copes.
- Full test suite, scenario runner and a small load test run the same way.
- No real gateways/vendors/hubs/departments — build simulators for the
  payment gateway, SMS vendor, WhatsApp vendor, a scanning hub, and a
  department endpoint, each with switches to inject the failures above.

## Deliverables (per original brief; "live URL" is overridden to "Not deployed")
1. Source code — every service, worker, simulator, test, scenario runner, load
   test, meaningful commit history.
2. README — one-command setup from fresh clone; how to run tests, scenario
   runner, load test; how to scale a worker; demo logins; video link; index
   of the docs below.
3. Solution document (`docs/solution.md`) — derived requirements, conflicts
   and decisions, architecture diagram, service/worker boundaries with
   reasons, ADRs, scenario pass/fail table, known bugs, AI-usage log.
4. Interface docs — `docs/openapi.yaml` for every endpoint, `docs/events.md`
   catalogue of every event/queue (shapes, versions, producers, consumers,
   retry rules, department verification of notifications).
5. Operations document (`docs/operations.md`) — scaled-down admit-card-release
   and result-day handling: what scales, what breaks first, queue drain,
   correctness of marks/money, monitoring/alerts, rough monthly cost.
6. Live deployment — **not applicable this run; write "Not deployed".**
7. Walkthrough video (≤3 min) — architecture, one candidate end to end through
   events/queues, then scenario 4 or 11 live with a worker killed and
   invariants holding.

## Evaluation order
1. Correctness under failure (invariants hold against reviewer scenarios).
2. Architecture (boundaries, event/queue design, degraded-mode behaviour).
3. Problem understanding (derived requirements, resolved conflicts).
4. Tests, scenario runner, load test (do they prove what they claim, do they pass).
5. Judgement and honesty (what was built first, what was left out, how it's reported).
6. Code quality and operability.
