import type { Channel } from 'amqplib';
import { EVENTS_EXCHANGE } from '@parikshahub/config';
import type { EventEnvelope } from '@parikshahub/events';

/**
 * Publishes an already-built envelope to the events exchange, routed by
 * queue name. Called only by the outbox relay -- never directly from
 * request/handler code (see distributed-patterns skill, rule 1).
 */
export function publishEvent(
  channel: Channel,
  routingKey: string,
  envelope: EventEnvelope,
): boolean {
  return channel.publish(EVENTS_EXCHANGE, routingKey, Buffer.from(JSON.stringify(envelope)), {
    persistent: true,
    contentType: 'application/json',
    messageId: envelope.eventId,
  });
}
