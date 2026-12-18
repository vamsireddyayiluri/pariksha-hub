import { z } from 'zod';

/**
 * Demo event used only to prove the outbox -> relay -> broker -> inbox
 * pipeline end to end (see services/payment-service and
 * workers/allocation-worker). Not an exam-domain event -- a template for how
 * every real event type will be declared.
 */
export const TEST_EVENT_TYPE = 'payment.test-event';
export const TEST_EVENT_VERSION = 1;

export const testEventPayloadSchema = z.object({
  message: z.string().min(1),
});

export type TestEventPayload = z.infer<typeof testEventPayloadSchema>;
