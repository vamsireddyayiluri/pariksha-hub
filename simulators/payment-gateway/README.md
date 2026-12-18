# payment-gateway simulator (not scaffolded yet)

Will simulate the exam-fee payment gateway: confirms by callback *and* by
status query (which don't always agree), with switches to inject a timeout,
a duplicate callback, and a late callback (see `docs/assumptions.md` A-006,
A-009). Backs scenario 1.
