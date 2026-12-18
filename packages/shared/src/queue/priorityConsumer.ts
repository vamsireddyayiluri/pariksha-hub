import type { Channel } from 'amqplib';
import type { Logger } from 'pino';
import type { EventEnvelope } from '@parikshahub/events';
import { handleMessageWithRetry } from './consumer';

export interface PriorityConsumeOptions {
  channel: Channel;
  urgentQueue: string;
  bulkQueue: string;
  logger: Logger;
  onMessage: (envelope: EventEnvelope, queue: string) => Promise<void>;
  /** How long to wait before polling again when both queues are empty. */
  idlePollIntervalMs?: number;
  maxAttempts?: number;
  baseDelayMs?: number;
}

export interface PriorityConsumer {
  stop: () => Promise<void>;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Drains `urgentQueue` completely before ever touching `bulkQueue`, so
 * urgent work (e.g. a single reissued admit card) is never stuck behind a
 * bulk backlog. Uses polling `channel.get` rather than two `channel.consume`
 * subscriptions so priority is deterministic rather than left to amqplib's
 * internal delivery interleaving.
 */
export function startPriorityConsumer(options: PriorityConsumeOptions): PriorityConsumer {
  const { channel, urgentQueue, bulkQueue, logger, onMessage } = options;
  const idlePollIntervalMs = options.idlePollIntervalMs ?? 50;
  let stopped = false;
  let loopDone: Promise<void> = Promise.resolve();

  async function loop(): Promise<void> {
    while (!stopped) {
      const urgentMsg = await channel.get(urgentQueue, { noAck: false });
      if (urgentMsg) {
        await handleMessageWithRetry({
          channel,
          queue: urgentQueue,
          msg: urgentMsg,
          logger,
          onMessage: (envelope) => onMessage(envelope, urgentQueue),
          maxAttempts: options.maxAttempts,
          baseDelayMs: options.baseDelayMs,
        });
        continue;
      }

      const bulkMsg = await channel.get(bulkQueue, { noAck: false });
      if (bulkMsg) {
        await handleMessageWithRetry({
          channel,
          queue: bulkQueue,
          msg: bulkMsg,
          logger,
          onMessage: (envelope) => onMessage(envelope, bulkQueue),
          maxAttempts: options.maxAttempts,
          baseDelayMs: options.baseDelayMs,
        });
        continue;
      }

      await delay(idlePollIntervalMs);
    }
  }

  loopDone = loop();

  return {
    stop: async () => {
      stopped = true;
      await loopDone;
    },
  };
}
