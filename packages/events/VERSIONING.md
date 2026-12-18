# Event versioning convention

Every event type in ParikshaHub follows this contract (enforced by
`EventEnvelope` below, and checked by the `architecture-reviewer` subagent
and `/review-invariants`):

1. **One file per event type+version**: `src/events/<name>.v<N>.ts`, exporting
   its payload zod schema, its inferred TS type, and its `type` string
   constant (e.g. `"payment.test-event"`).
2. **Never mutate a published payload shape.** A breaking change (removed/
   renamed/retyped field) always creates `<name>.v<N+1>.ts` as a new file; the
   old file and its schema stay published and consumed until every consumer
   has migrated.
3. **Additive, non-breaking changes** (a new optional field) may stay on the
   same version, but prefer bumping anyway when in doubt — cheap now,
   expensive to argue about later.
4. **Old and new versions run side by side.** A consumer checks
   `envelope.version` and either handles both shapes or safely ignores a
   version it doesn't understand yet (never crashes on an unknown version).
5. **`type` strings are `<owning-domain>.<event-name>`**, lower-kebab/dot
   case, e.g. `payment.test-event`, `allocation.seat-assigned`.
6. Every event is wrapped in the shared `EventEnvelope<T>` (see `envelope.ts`)
   — never publish a bare payload.
