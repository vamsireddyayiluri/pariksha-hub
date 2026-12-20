import type { Channel } from 'amqplib';
import { EVENTS_EXCHANGE, QUEUE_NAMES } from '@parikshahub/config';

function retryQueueName(queue: string): string {
  return `${queue}.retry`;
}

function dlqName(queue: string): string {
  return `${queue}.dlq`;
}

/**
 * Declares the topic exchange, every queue in QUEUE_NAMES bound to it by
 * name, plus each queue's `.retry` (TTL-per-message, dead-letters back to the
 * main queue) and `.dlq` (terminal) queues. Idempotent -- safe to call on
 * every worker startup.
 */
export async function declareTopology(channel: Channel): Promise<void> {
  await channel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });

  for (const queue of Object.values(QUEUE_NAMES)) {
    await channel.assertQueue(queue, { durable: true });
    await channel.bindQueue(
      queue,
      EVENTS_EXCHANGE,
      queue === QUEUE_NAMES.paymentWaivers
        ? 'candidate.fee-waiver-approved'
        : queue === QUEUE_NAMES.paymentStatusEvents
          ? 'payment.exam-fee-status-changed'
          : queue === QUEUE_NAMES.scoringScanSheets
            ? 'scanning.sheet.received'
            : queue,
    );

    await channel.assertQueue(retryQueueName(queue), {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': '',
        'x-dead-letter-routing-key': queue,
      },
    });

    await channel.assertQueue(dlqName(queue), { durable: true });
  }
}

export { retryQueueName, dlqName };
