import type { AdmitCardPrismaClient } from '@parikshahub/database/admit-card';
import type { ClaimedOutboxEvent, OutboxRelayStore } from '@parikshahub/shared';

export class PrismaAdmitCardOutboxStore implements OutboxRelayStore {
  constructor(private readonly prisma: AdmitCardPrismaClient) {}

  claimBatch(
    workerId: string,
    now: Date,
    leaseExpiresAt: Date,
    limit: number,
  ): Promise<ClaimedOutboxEvent[]> {
    return this.prisma.$queryRaw<ClaimedOutboxEvent[]>`
      WITH candidates AS (
        SELECT "id"
        FROM "admit_card"."OutboxMessage"
        WHERE "publishedAt" IS NULL
          AND "availableAt" <= ${now}
          AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= ${now})
        ORDER BY "createdAt", "id"
        FOR UPDATE SKIP LOCKED
        LIMIT ${limit}
      )
      UPDATE "admit_card"."OutboxMessage" AS outbox
      SET "leaseOwner" = ${workerId},
          "leaseExpiresAt" = ${leaseExpiresAt},
          "attempts" = outbox."attempts" + 1
      FROM candidates
      WHERE outbox."id" = candidates."id"
      RETURNING outbox."id", outbox."eventId", outbox."type", outbox."version",
                outbox."correlationId", outbox."causationId", outbox."occurredAt",
                outbox."producer", outbox."payload", outbox."attempts"
    `;
  }

  async markPublished(id: string, workerId: string, now: Date): Promise<boolean> {
    const changed = await this.prisma.$executeRaw`
      UPDATE "admit_card"."OutboxMessage"
      SET "publishedAt" = ${now}, "leaseOwner" = NULL, "leaseExpiresAt" = NULL,
          "lastError" = NULL
      WHERE "id" = ${id}::uuid AND "leaseOwner" = ${workerId} AND "publishedAt" IS NULL
    `;
    return changed === 1;
  }

  async releaseForRetry(
    id: string,
    workerId: string,
    retryAt: Date,
    error: string,
  ): Promise<boolean> {
    const changed = await this.prisma.$executeRaw`
      UPDATE "admit_card"."OutboxMessage"
      SET "availableAt" = ${retryAt}, "leaseOwner" = NULL, "leaseExpiresAt" = NULL,
          "lastError" = ${error}
      WHERE "id" = ${id}::uuid AND "leaseOwner" = ${workerId} AND "publishedAt" IS NULL
    `;
    return changed === 1;
  }
}
