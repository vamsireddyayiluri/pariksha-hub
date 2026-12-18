# AI Agent Setup — Index

This indexes the Claude Code configuration created for ParikshaHub. No
application code lives here — this is agent context, rules, and tooling for
the scaffold phase that follows.

## Context (load these first)
- [`CLAUDE.md`](../../CLAUDE.md) — always-loaded project summary, stack,
  layout, invariants, scenarios, scope priority, hard rules.
- [`domain-brief.md`](./domain-brief.md) — full condensed assessment brief
  (stakeholder quotes, facts, architecture requirements, deliverables,
  evaluation order). Load on demand when `CLAUDE.md`'s condensed version
  isn't enough detail.
- [`../assumptions.md`](../assumptions.md) — every open-question judgement
  call, logged with reason and affected scenarios. Append via `/assume`.

## Skills (`.claude/skills/*/SKILL.md`)
Auto-triggered by description; each is a focused rulebook, under 100 lines:
- `distributed-patterns` — outbox/inbox, idempotency, retries, sagas.
- `backend-standards` — TS/Express layering, validation, errors, logging.
- `database-prisma` — ownership, invariant-enforcing constraints, locking.
- `testing-and-scenarios` — Vitest/fast-check/scenario-runner/k6 conventions.
- `ui-ux-standards` — shared component kit and per-role screens.
- `docs-and-git` — commit style, ADR/solution/events templates.
- `definition-of-done` — the pre-commit checklist (also run by `/dod`).
- `ai-usage-log` — how to log AI use honestly (also run by `/log-ai`).

## Subagents (`.claude/agents/*.md`)
- `invariant-reviewer` — read-only, checks a diff against the 10 invariants.
- `scenario-tester` — implements and runs tests for one numbered scenario.
- `architecture-reviewer` — read-only, checks boundaries/events/circular deps.
- `docs-writer` — keeps `docs/` and README in sync with real code.
- `ui-reviewer` — checks screens against `ui-ux-standards`.

## Slash commands (`.claude/commands/*.md`)
`/review-invariants`, `/scenario <n>`, `/new-event <name>`, `/new-adr <title>`,
`/assume <question>`, `/log-ai <summary>`, `/dod`, `/status`.

## Settings and hooks (`.claude/settings.json`, `.claude/hooks/*.js`)
- Permissions allow the project's real tools (`npm`, `npx`, `docker compose`,
  read-only/local git, `node`, `k6`) and deny `.env*` reads/writes (except
  `.env.example`), `git push`, `rm -rf`, and `curl | sh`.
- `pre-tool-use-block-secrets.js` (PreToolUse on Edit/Write/MultiEdit) —
  blocks writes to `.env` files and content matching obvious secret patterns.
- `post-tool-use-prettier.js` (PostToolUse on Edit/Write/MultiEdit) — formats
  a changed `.ts`/`.tsx` file with Prettier; never runs a full build; skips
  silently if `node_modules`/Prettier isn't installed yet.
- `stop-typecheck.js` (Stop) — if a `tsconfig.json` exists and `.ts`/`.tsx`
  files changed (per `git status`), runs `tsc --noEmit` and blocks Stop with
  the errors on failure; skips silently before the scaffold exists.

## Repo hygiene
`.gitignore`, `.editorconfig` — agent/editor conventions only; no app
scaffolding.

## How to use this day-to-day
1. Start any work session by letting `CLAUDE.md` load (automatic).
2. Pull in `domain-brief.md` or a skill explicitly when you need the full
   detail it holds.
3. Use the subagents for read-only review before merging risky changes.
4. Use the slash commands for the repeatable flows (new scenario, new event,
   new ADR, logging an assumption or AI usage, checking definition-of-done,
   getting real scenario status).
5. Hooks run automatically; they're silent no-ops until the project is
   scaffolded (no tsconfig, no node_modules, no git repo).
