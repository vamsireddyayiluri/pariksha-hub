import { EVENTS_EXCHANGE } from '@parikshahub/config';
import type { EventEnvelope } from '@parikshahub/events';
import type { ConfirmChannel } from 'amqplib';
import type { Logger } from 'pino';
import type { Clock } from './clock';

export interface ClaimedOutboxEvent {
  id: string;
  eventId: string;
  type: string;
  version: number;
  correlationId: string;
  causationId: string | null;
  occurredAt: Date;
  producer: string;
  payload: unknown;
  attempts: number;
}

export interface OutboxRelayStore {
  claimBatch(
    workerId: string,
    now: Date,
    leaseExpiresAt: Date,
    limit: number,
  ): Promise<ClaimedOutboxEvent[]>;
  markPublished(id: string, workerId: string, now: Date): Promise<boolean>;
  releaseForRetry(
    id: string,
    workerId: string,
    retryAt: Date,
    error: string,
  ): Promise<boolean>;
}

export interface TransactionalOutboxRelayOptions {
  store: OutboxRelayStore;
  channel: ConfirmChannel;
  clock: Clock;
  logger: Logger;
  workerId: string;
  batchSize?: number;
  leaseMs?: number;
}

export class TransactionalOutboxRelay {
  private readonly batchSize: number;
  private readonly leaseMs: number;

  constructor(private readonly options: TransactionalOutboxRelayOptions) {
    this.batchSize = options.batchSize ?? 25;
    this.leaseMs = options.leaseMs ?? 30_000;
  }

  async publishBatch(): Promise<number> {
    const now = this.options.clock.now();
    const events = await this.options.store.claimBatch(
      this.options.workerId,
      now,
      new Date(now.getTime() + this.leaseMs),
      this.batchSize,
    );
    let published = 0;
    for (const event of events) {
      try {
        await this.publish(event);
        const marked = await this.options.store.markPublished(
          event.id,
          this.options.workerId,
          this.options.clock.now(),
        );
        if (!marked) {
          this.options.logger.warn(
            {
              eventId: event.eventId,
              correlationId: event.correlationId,
              type: event.type,
            },
            'outbox event lease was lost after broker confirmation',
          );
          continue;
        }
        published += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown publish error';
        const retryDelayMs = Math.min(
          60_000,
          1_000 * 2 ** Math.min(event.attempts - 1, 6),
        );
        this.options.logger.error(
          {
            err: error,
            eventId: event.eventId,
            correlationId: event.correlationId,
            type: event.type,
          },
          'outbox event publish failed',
        );
        await this.options.store.releaseForRetry(
          event.id,
          this.options.workerId,
          new Date(this.options.clock.now().getTime() + retryDelayMs),
          message.slice(0, 4000),
        );
      }
    }
    return published;
  }

  async run(signal: AbortSignal, idleDelayMs = 250): Promise<void> {
    while (!signal.aborted) {
      if (await this.publishBatch() === 0) {
        await delay(idleDelayMs, signal);
      }
    }
  }

  private publish(event: ClaimedOutboxEvent): Promise<void> {
    const envelope: EventEnvelope = {
      eventId: event.eventId,
      type: event.type,
      version: event.version,
      correlationId: event.correlationId,
      causationId: event.causationId,
      occurredAt: event.occurredAt.toISOString(),
      producer: event.producer,
      payload: event.payload,
    };
    return new Promise((resolve, reject) => {
      this.options.channel.publish(
        EVENTS_EXCHANGE,
        event.type,
        Buffer.from(JSON.stringify(envelope)),
        {
          persistent: true,
          contentType: 'application/json',
          messageId: event.eventId,
          correlationId: event.correlationId,
          type: event.type,
          headers: { version: event.version },
        },
        (error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        },
      );
    });
  }
}

function delay(milliseconds: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, milliseconds);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
