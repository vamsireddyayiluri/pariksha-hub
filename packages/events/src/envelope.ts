import { randomUUID } from 'node:crypto';
import { z } from 'zod';

/**
 * Every event published on the broker is wrapped in this envelope. See
 * VERSIONING.md for the versioning convention. Fields match the
 * `distributed-patterns` skill's envelope rule exactly.
 */
export interface EventEnvelope<TPayload = unknown> {
  eventId: string;
  type: string;
  version: number;
  correlationId: string;
  causationId: string | null;
  /** ISO-8601 instant, taken from the producer's injectable Clock. */
  occurredAt: string;
  producer: string;
  payload: TPayload;
}

export const eventEnvelopeSchema = z.object({
  eventId: z.string().min(1),
  type: z.string().min(1),
  version: z.number().int().positive(),
  correlationId: z.string().min(1),
  causationId: z.string().min(1).nullable(),
  occurredAt: z.string().min(1),
  producer: z.string().min(1),
  payload: z.unknown(),
});

export interface CreateEnvelopeInput<TPayload> {
  type: string;
  version: number;
  producer: string;
  correlationId: string;
  causationId?: string | null;
  payload: TPayload;
  /** Instant to stamp as `occurredAt` — pass `clock.now()`, never `new Date()` directly. */
  occurredAt: Date;
}

export function createEventEnvelope<TPayload>(
  input: CreateEnvelopeInput<TPayload>,
): EventEnvelope<TPayload> {
  return {
    eventId: randomUUID(),
    type: input.type,
    version: input.version,
    correlationId: input.correlationId,
    causationId: input.causationId ?? null,
    occurredAt: input.occurredAt.toISOString(),
    producer: input.producer,
    payload: input.payload,
  };
}

/** Parses and validates an envelope shape read off the wire (e.g. from RabbitMQ). */
export function parseEventEnvelope(raw: unknown): EventEnvelope {
  return eventEnvelopeSchema.parse(raw) as EventEnvelope;
}
