# ParikshaHub — Agent Context

## Project
ParikshaHub is a distributed exam platform for the Algohire Software Engineer
take-home: a state recruitment board's exam, from application to final
selection — fees, centre allocation, admit cards, answer-sheet scanning,
scoring, key objections, normalisation, result publication, notifications.
Solo build, ~31 hours, runs locally only. No deployment, no paid infra.
Full facts live in `docs/ai/domain-brief.md`. Load it before any work that
touches requirements, scenarios, or invariants.

## Stack (fixed — do not substitute)
React + Vite + TypeScript · Node + Express + TypeScript · PostgreSQL + Prisma ·
Redis · RabbitMQ · MinIO · Docker Compose · OpenAPI · Vitest · fast-check · k6 ·
npm workspaces.

## Repo layout
`apps/web`, `services/*`, `workers/*`, `simulators/*`,
`packages/{database,shared,events,config}`, `tests/{unit,integration,scenarios,load}`,
`docs/`.

## Invariants (verbatim — hold at every moment, under any concurrency, retry, restart, reorder)
1. No applicant is charged the exam fee more than once, and an upheld objection is refunded exactly once.
2. No centre and shift is ever allocated more candidates than it has seats.
3. Each candidate holds exactly one seat. Running the allocation again on the same data gives exactly the same result.
4. No answer sheet is lost, or scored twice, however many times it is uploaded.
5. Every mark traces back to its sheet image, the answer key version and the normalisation version that produced it.
6. A result is published only when every sheet has been scored against the final key. Nobody sees any result before the announced minute.
7. A published result never changes silently. Every correction is a new, numbered revision with a reason, visible to the candidate and to the departments affected.
8. An admit card or selection that has been replaced or withdrawn shows as invalid everywhere, including in its QR code.
9. Every candidate is notified of their result through at least one channel, and no candidate gets the same notification twice on the same channel.
10. No one sees another candidate's personal details, photo or answer sheet.

## Scenarios (one line each — full detail in domain-brief.md)
1. Payment gateway times out, sends the success callback twice, one an hour late.
2. Allocation for 9 lakh applicants: no overfill, accessibility met, deterministic rerun.
3. A 900-candidate centre cancels 3 days out; affected candidates moved, re-issued, notified once.
4. Admit card generation for 9 lakh candidates survives a worker kill: no gaps, no duplicates.
5. A photo update regenerates only that candidate's card, ahead of the bulk run.
6. Mass admit-card downloads while generation is still running; no collapse.
7. A hub upload breaks and resumes; another hub double-uploads the same batch.
8. 3,000 unreadable sheets go to human review; rest of scoring doesn't wait unless it must.
9. 12,000 paid objections; upheld ones refunded exactly once.
10. Revised key changes 3 answers, drops 1 question; affected sheets re-scored, renormalised, explained.
11. A scoring worker crashes mid-way through re-scoring 3 lakh sheets.
12. Results go live at the announced minute for everyone; lookups survive scoring services being down.
13. 9 lakh SMS through a vendor capped at 100/s that silently drops 2%; unreached candidates found and reached another way, no duplicates.
14. Post-publication normalisation fix: ranks change, departments notified, one endpoint down a day.
15. Late, out-of-order attendance; a sheet for an absent candidate is flagged, not scored.
16. A corrupt sheet image doesn't block the queue; someone is told.
17. An event type changes shape; old and new consumer versions run side by side.
18. The merit list is deleted and rebuilt from history, matching the published one exactly.

## Scope priority
1st: scenarios 1, 2, 4, 7, 10. 2nd: 3, 5, 9, 11, 12, 13, 16. 3rd: 14, 15, 17, 18.

## Commands (to be filled once scripts exist)
| Purpose | Command |
|---|---|
| Install | TBD |
| Start whole platform | TBD |
| Run unit/integration tests | TBD |
| Run scenario runner | TBD |
| Run load test | TBD |
| Typecheck / lint | TBD |

## Hard rules
- Services own their data; never read another service's tables; communicate only via events.
- State change + event publish use a transactional outbox. Consumers use an inbox/idempotency table.
- Money is integer paise or `numeric`, never float. Marks use integer quarter-marks or `numeric`.
- Time comes from an injectable clock. Randomness comes from a seeded RNG. Allocation and ordering must be deterministic.
- No `any`, no silent catch, no fake retry/idempotency, no claiming something works without running it.
- Never edit `.env`, never commit secrets or real personal data.
- Ask before adding infrastructure or dependencies; justify each in an ADR.
- Write down every assumption in `docs/assumptions.md`.
- Conventional commits, small commits, no pushes after the deadline.

## Definition of done
Before claiming anything is done, run the `definition-of-done` skill's checklist.
