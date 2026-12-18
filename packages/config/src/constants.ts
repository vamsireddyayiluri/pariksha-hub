/**
 * Shared, non-secret configuration constants. Secrets (passwords, URLs with
 * credentials) always come from env vars (see .env.example) — never here.
 */

export const SERVICE_PORTS = {
  candidate: 4001,
  payment: 4002,
  allocation: 4003,
} as const;

export const QUEUE_NAMES = {
  allocationUrgent: 'allocation.urgent',
  allocationBulk: 'allocation.bulk',
  scanningUrgent: 'scanning.urgent',
  scanningBulk: 'scanning.bulk',
} as const;

export const DEAD_LETTER_EXCHANGE = 'dlx';
export const EVENTS_EXCHANGE = 'events';

export const MINIO_BUCKETS = {
  sheets: 'sheets',
  admitCards: 'admit-cards',
} as const;

export const CORRELATION_HEADER = 'x-correlation-id';

/** Max delivery attempts before a message is routed to its DLQ. */
export const MAX_DELIVERY_ATTEMPTS = 5;

/** Base back-off (ms) for the exponential retry schedule; doubles per attempt. */
export const RETRY_BASE_DELAY_MS = 1_000;
