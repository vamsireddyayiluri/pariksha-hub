# Payment gateway simulator

The simulator exposes `POST /transactions`, `GET /transactions/:id`, and
`GET /checkout/:id`.
`src/gateway.ts` contains the in-process core; it accepts an injected clock,
scheduler, transaction-ID generator and callback delivery function.
`GatewayFaults` controls create-response delay and timeout, callback delay,
duplication and duplicate delay, and independent callback/query statuses.
For an hour-late duplicate, set `PAYMENT_GATEWAY_DUPLICATE_CALLBACK=true` and
`PAYMENT_GATEWAY_DUPLICATE_DELAY_MS=3600000`.

The simulator accepts a charge before a delayed response times out. Repeating
the same idempotency key and amount returns the same transaction, without
creating another charge or scheduling more callbacks. A different amount for
the same key is rejected. Inspect `getCallbackFailures()` after driving the
scheduler: delivery failures are recorded, not retried.

All simulator data is in memory and is lost on restart. The payment service
uses the simulator's create and status-query APIs; the candidate-service
waiver producer, RabbitMQ consumer/relay, shared invariant checker and
scenario runner are not implemented yet. Callback delivery failures are
visible at `GET /callbacks/failures`.

Configuration is through the `PAYMENT_GATEWAY_*` environment variables in
the root `.env.example`. Scenario 1 tests have been authored but have not
been run yet.
