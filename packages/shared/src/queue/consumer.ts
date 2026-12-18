import type { Channel, Message } from 'amqplib';
import type { Logger } from 'pino';
import { MAX_DELIVERY_ATTEMPTS, RETRY_BASE_DELAY_MS } from '@parikshahub/config';
import { parseEventEnvelope, type EventEnvelope } from '@parikshahub/events';
import { SeededRng } from '../rng';
import { dlqName, retryQueueName } from './topology';

export interface HandleWithRetryOptions {
  channel: Channel;
  queue: string;
  msg: Message;
  logger: Logger;
  onMessage: (envelope: EventEnvelope, raw: Message) => Promise<void>;
  maxAttempts?: number;
  baseDelayMs?: number;
}

function getRetryCount(msg: Message): number {
  const raw = msg.properties.headers?.['x-retry-count'];
  return typeof raw === 'number' ? raw : 0;
}

/**
 * Shared retry/DLQ logic used by both the event-driven consumer and the
 * urgent/bulk priority poller: on handler failure the message is
 * re-published to `<queue>.retry` with a per-message TTL that dead-letters
 * it back onto the main queue; past `maxAttempts` it goes to `<queue>.dlq`
 * instead. The original delivery is always acked.
 */
export async function handleMessageWithRetry(options: HandleWithRetryOptions): Promise<void> {
  const { channel, queue, msg, logger, onMessage } = options;
  const maxAttempts = options.maxAttempts ?? MAX_DELIVERY_ATTEMPTS;
  const baseDelayMs = options.baseDelayMs ?? RETRY_BASE_DELAY_MS;
  const retryCount = getRetryCount(msg);
  const headerCorrelationId = msg.properties.headers?.['x-correlation-id'];
  let correlationId = typeof headerCorrelationId === 'string' ? headerCorrelationId : undefined;

  try {
    const envelope = parseEventEnvelope(JSON.parse(msg.content.toString()));
    correlationId = envelope.correlationId;
    await onMessage(envelope, msg);
    channel.ack(msg);
  } catch (err) {
    const nextAttempt = retryCount + 1;
    const headers = { ...msg.properties.headers, 'x-retry-count': nextAttempt };
    const log = correlationId ? logger.child({ correlationId }) : logger;

    if (nextAttempt >= maxAttempts) {
      log.error(
        { err, queue, attempts: nextAttempt },
        'message exceeded max attempts, sending to DLQ',
      );
      channel.sendToQueue(dlqName(queue), msg.content, {
        ...msg.properties,
        headers: { ...headers, 'x-last-error': String(err) },
      });
    } else {
      const messageId = msg.properties.messageId ?? msg.content.toString('base64');
      const jitter = new SeededRng(`${messageId}:${nextAttempt}`).next();
      const delayMs = Math.floor(baseDelayMs * 2 ** retryCount * (0.5 + jitter));
      log.warn({ err, queue, attempt: nextAttempt, delayMs }, 'message failed, scheduling retry');
      channel.sendToQueue(retryQueueName(queue), msg.content, {
        ...msg.properties,
        headers,
        expiration: String(delayMs),
      });
    }
    channel.ack(msg);
  }
}

export interface ConsumeQueueOptions {
  channel: Channel;
  queue: string;
  logger: Logger;
  onMessage: (envelope: EventEnvelope, raw: Message) => Promise<void>;
  prefetch?: number;
  maxAttempts?: number;
  baseDelayMs?: number;
}

/** Event-driven consumption of a single queue (used for bulk-only workers). */
export async function consumeQueue(options: ConsumeQueueOptions): Promise<string> {
  const { channel, queue } = options;
  await channel.prefetch(options.prefetch ?? 10);

  const { consumerTag } = await channel.consume(
    queue,
    (msg) => {
      if (!msg) return;
      void handleMessageWithRetry({ ...options, msg });
    },
    { noAck: false },
  );

  return consumerTag;
}
