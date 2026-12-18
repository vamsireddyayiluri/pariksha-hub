import { describe, expect, it } from 'vitest';
import { createEventEnvelope, eventEnvelopeSchema, parseEventEnvelope } from './envelope';

describe('createEventEnvelope', () => {
  it('stamps occurredAt from the given Date, generates a fresh eventId, defaults causationId to null', () => {
    const occurredAt = new Date('2026-12-19T10:00:00.000Z');
    const envelope = createEventEnvelope({
      type: 'payment.test-event',
      version: 1,
      producer: 'payment-service',
      correlationId: 'corr-1',
      payload: { message: 'hi' },
      occurredAt,
    });

    expect(envelope.occurredAt).toBe('2026-12-19T10:00:00.000Z');
    expect(envelope.causationId).toBeNull();
    expect(envelope.eventId).toMatch(/^[0-9a-f-]{36}$/);
    expect(eventEnvelopeSchema.safeParse(envelope).success).toBe(true);
  });

  it('two envelopes created back to back get different eventIds', () => {
    const base = {
      type: 'payment.test-event',
      version: 1,
      producer: 'payment-service',
      correlationId: 'corr-1',
      payload: { message: 'hi' },
      occurredAt: new Date(),
    };
    const a = createEventEnvelope(base);
    const b = createEventEnvelope(base);
    expect(a.eventId).not.toBe(b.eventId);
  });
});

describe('parseEventEnvelope', () => {
  it('accepts a well-formed envelope', () => {
    const envelope = createEventEnvelope({
      type: 'payment.test-event',
      version: 1,
      producer: 'payment-service',
      correlationId: 'corr-1',
      payload: { message: 'hi' },
      occurredAt: new Date(),
    });
    expect(parseEventEnvelope(envelope)).toEqual(envelope);
  });

  it('throws on a malformed envelope (missing required field)', () => {
    expect(() => parseEventEnvelope({ type: 'x' })).toThrow();
  });
});
