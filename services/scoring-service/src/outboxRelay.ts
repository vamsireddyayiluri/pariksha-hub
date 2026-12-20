import { EVENTS_EXCHANGE } from '@parikshahub/config';
import { type ScoringPrismaClient, type Prisma } from '@parikshahub/database/scoring';
import type { EventEnvelope } from '@parikshahub/events';
import { type Clock } from '@parikshahub/shared';
import type { ConfirmChannel } from 'amqplib';
import type { Logger } from 'pino';

interface ClaimedEvent {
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

export class ScoringOutboxRelay {
  constructor(private readonly options: {
    prisma: ScoringPrismaClient;
    channel: ConfirmChannel;
    clock: Clock;
    logger: Logger;
    workerId: string;
    leaseMs?: number;
    batchSize?: number;
  }) {}

  async publishBatch(): Promise<number> {
    const now = this.options.clock.now();
    const batchSize = this.options.batchSize ?? 25;
    const leaseExpiresAt = new Date(now.getTime() + (this.options.leaseMs ?? 30_000));
    const claimed = await this.options.prisma.$queryRaw<ClaimedEvent[]>`
      WITH candidates AS (
        SELECT "id"
        FROM "scoring"."OutboxMessage"
        WHERE "publishedAt" IS NULL
          AND "availableAt" <= ${now}
          AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= ${now})
        ORDER BY "createdAt", "id"
        FOR UPDATE SKIP LOCKED
        LIMIT ${batchSize}
      )
      UPDATE "scoring"."OutboxMessage" AS outbox
      SET "leaseOwner" = ${this.options.workerId},
          "leaseExpiresAt" = ${leaseExpiresAt},
          "attempts" = outbox."attempts" + 1
      FROM candidates
      WHERE outbox."id" = candidates."id"
      RETURNING outbox."id", outbox."eventId", outbox."type", outbox."version",
                outbox."correlationId", outbox."causationId", outbox."occurredAt",
                outbox."producer", outbox."payload", outbox."attempts"
    `;
    let published = 0;
    for (const row of claimed) {
      try {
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
            (error) => error ? reject(error) : resolve(),
          );
        });
        const updated = await this.options.prisma.outboxMessage.updateMany({
          where: { id: row.id, leaseOwner: this.options.workerId, publishedAt: null },
          data: {
            publishedAt: this.options.clock.now(),
            leaseOwner: null,
            leaseExpiresAt: null,
            lastError: null,
          },
        });
        if (updated.count === 1) published += 1;
      } catch (error) {
        const retryDelayMs = Math.min(60_000, 1_000 * 2 ** Math.min(row.attempts - 1, 6));
        this.options.logger.error(
          { err: error, eventId: row.eventId, correlationId: row.correlationId },
          'scoring outbox publish failed',
        );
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
    }
    return published;
  }

  async run(signal: AbortSignal, idleDelayMs = 250): Promise<void> {
    while (!signal.aborted) {
      if (await this.publishBatch() === 0) await this.delay(idleDelayMs, signal);
    }
  }

  private delay(ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.resolve();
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
