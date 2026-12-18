# Load tests (not implemented yet)

This directory will hold k6 scripts for result lookups and other hot paths,
parameterised by target RPS and duration, run against the real Docker Compose
stack.

Not built in this phase. `npm run load-test` currently exits non-zero and says
so plainly — it does not report invented numbers.
