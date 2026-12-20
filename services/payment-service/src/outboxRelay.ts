import { EVENTS_EXCHANGE } from '@parikshahub/config';
import type { EventEnvelope } from '@parikshahub/events';
import type { ConfirmChannel } from 'amqplib';
import type { Logger } from 'pino';
import { type Clock } from '@parikshahub/shared';
import { type PaymentPrismaClient, type Prisma } from '@parikshahub/database/payment';

interface ClaimedOutboxEvent {
  id: string;
  eventId: string;
  type: string;
  version: number;
  correlationId: string;
  causationId: string | null;
  occurredAt: Date;
  producer: string;
  payload: Prisma.JsonValue;
  attempts: number;
}

export interface PaymentOutboxRelayOptions {
  prisma: PaymentPrismaClient;
  channel: ConfirmChannel;
  clock: Clock;
  logger: Logger;
  workerId: string;
  batchSize?: number;
  leaseMs?: number;
}

export class PaymentOutboxRelay {
  private readonly batchSize: number;
  private readonly leaseMs: number;

  constructor(private readonly options: PaymentOutboxRelayOptions) {
    this.batchSize = options.batchSize ?? 25;
    this.leaseMs = options.leaseMs ?? 30_000;
  }

  async publishBatch(): Promise<number> {
    const now = this.options.clock.now();
    const claimed = await this.claim(now);
    let published = 0;
    for (const row of claimed) {
      try {
        await this.publish(row);
        const marked = await this.options.prisma.outboxMessage.updateMany({
          where: { id: row.id, leaseOwner: this.options.workerId, publishedAt: null },
          data: {
            publishedAt: this.options.clock.now(),
            leaseOwner: null,
            leaseExpiresAt: null,
            lastError: null,
          },
        });
        if (marked.count !== 1) {
          this.options.logger.warn(
            { correlationId: row.correlationId, eventId: row.eventId, type: row.type },
            'outbox event was confirmed but its lease was lost before marking it published',
          );
          continue;
        }
        published += 1;
      } catch (error) {
        const log = this.options.logger.child({ correlationId: row.correlationId });
        log.error({ err: error, eventId: row.eventId, type: row.type }, 'outbox publish failed');
        await this.releaseForRetry(row, error);
      }
    }
    return published;
  }

  async run(signal: AbortSignal, idleDelayMs = 250): Promise<void> {
    while (!signal.aborted) {
      const published = await this.publishBatch();
      if (published === 0) {
        await this.delay(idleDelayMs, signal);
      }
    }
  }

  private async claim(now: Date): Promise<ClaimedOutboxEvent[]> {
    const leaseExpiresAt = new Date(now.getTime() + this.leaseMs);
    return this.options.prisma.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<ClaimedOutboxEvent[]>`
          WITH candidates AS (
            SELECT "id"
            FROM "payment"."OutboxMessage"
            WHERE "publishedAt" IS NULL
              AND "availableAt" <= ${now}
              AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= ${now})
            ORDER BY "createdAt", "id"
            FOR UPDATE SKIP LOCKED
            LIMIT ${this.batchSize}
          )
          UPDATE "payment"."OutboxMessage" AS outbox
          SET "leaseOwner" = ${this.options.workerId},
              "leaseExpiresAt" = ${leaseExpiresAt},
              "attempts" = outbox."attempts" + 1
          FROM candidates
          WHERE outbox."id" = candidates."id"
          RETURNING
            outbox."id",
            outbox."eventId",
            outbox."type",
            outbox."version",
            outbox."correlationId",
            outbox."causationId",
            outbox."occurredAt",
            outbox."producer",
            outbox."payload",
            outbox."attempts"
        `;
        return rows;
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  private async publish(row: ClaimedOutboxEvent): Promise<void> {
    const envelope: EventEnvelope = {
      eventId: row.eventId,
      type: row.type,
      version: row.version,
      correlationId: row.correlationId,
      causationId: row.causationId,
      occurredAt: row.occurredAt.toISOString(),
      producer: row.producer,
      payload: row.payload,
    };

    await new Promise<void>((resolve, reject) => {
      this.options.channel.publish(
        EVENTS_EXCHANGE,
        row.type,
        Buffer.from(JSON.stringify(envelope)),
        {
          persistent: true,
          contentType: 'application/json',
          messageId: row.eventId,
          correlationId: row.correlationId,
          type: row.type,
          headers: { version: row.version },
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

  private async releaseForRetry(row: ClaimedOutboxEvent, error: unknown): Promise<void> {
    const retryDelayMs = Math.min(60_000, 1_000 * 2 ** Math.min(row.attempts - 1, 6));
    await this.options.prisma.outboxMessage.updateMany({
      where: { id: row.id, leaseOwner: this.options.workerId, publishedAt: null },
      data: {
        availableAt: new Date(this.options.clock.now().getTime() + retryDelayMs),
        leaseOwner: null,
        leaseExpiresAt: null,
        lastError: error instanceof Error ? error.message.slice(0, 4000) : 'Unknown publish error',
      },
    });
  }

  private delay(ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const onAbort = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }
}
