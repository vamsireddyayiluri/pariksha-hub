import { randomUUID } from 'node:crypto';
import { PaymentPrismaClient } from '@parikshahub/database/payment';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PrismaPaymentRepository } from '../../../services/payment-service/src/repository';

const databaseUrl = process.env.PAYMENT_DATABASE_URL;
if (!databaseUrl) {
  throw new Error('PAYMENT_DATABASE_URL is required for payment integration tests');
}

const prisma = new PaymentPrismaClient({ datasources: { db: { url: databaseUrl } } });
const now = new Date('2026-12-19T00:00:00.000Z');
const repository = new PrismaPaymentRepository(prisma);
const applicants: string[] = [];
const transactionIds: string[] = [];
const eventIds: string[] = [];
const correlations: string[] = [];

describe('payment fee idempotency', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterEach(async () => {
    await prisma.$transaction(async (tx) => {
      if (correlations.length > 0) {
        await tx.outboxMessage.deleteMany({ where: { correlationId: { in: correlations } } });
      }
      if (eventIds.length > 0) {
        await tx.inboxMessage.deleteMany({ where: { eventId: { in: eventIds } } });
      }
      if (transactionIds.length > 0) {
        await tx.gatewayCallback.deleteMany({
          where: { gatewayTransactionId: { in: transactionIds } },
        });
      }
      if (applicants.length > 0) {
        await tx.examFeePayment.deleteMany({ where: { applicantId: { in: applicants } } });
      }
    });
    applicants.length = 0;
    transactionIds.length = 0;
    eventIds.length = 0;
    correlations.length = 0;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('creates one payment and one status event for duplicate success callbacks', async () => {
    const applicantId = randomUUID();
    const transactionId = `gateway-${randomUUID()}`;
    const correlationId = randomUUID();
    applicants.push(applicantId);
    transactionIds.push(transactionId);
    correlations.push(correlationId);

    const payment = await repository.getOrCreateExamFee(applicantId, now);
    const callback = {
      paymentId: payment.id,
      gatewayTransactionId: transactionId,
      callbackStatus: 'SUCCEEDED' as const,
      authoritativeStatus: 'SUCCEEDED' as const,
      callbackOccurredAt: now.toISOString(),
      correlationId,
    };

    await Promise.all([
      repository.reconcileCallback(callback, now),
      repository.reconcileCallback(callback, now),
    ]);

    expect(await prisma.examFeePayment.count({ where: { applicantId } })).toBe(1);
    expect(await prisma.examFeePayment.count({ where: { applicantId, status: 'SUCCEEDED' } })).toBe(1);
    expect(await prisma.gatewayCallback.count({ where: { gatewayTransactionId: transactionId } })).toBe(1);
    expect(await prisma.outboxMessage.count({ where: { correlationId } })).toBe(1);
  });

  it('persists callback/query disagreement and applies the queried status', async () => {
    const applicantId = randomUUID();
    const transactionId = `gateway-${randomUUID()}`;
    const correlationId = randomUUID();
    applicants.push(applicantId);
    transactionIds.push(transactionId);
    correlations.push(correlationId);

    const payment = await repository.getOrCreateExamFee(applicantId, now);
    const result = await repository.reconcileCallback(
      {
        paymentId: payment.id,
        gatewayTransactionId: transactionId,
        callbackStatus: 'SUCCEEDED',
        authoritativeStatus: 'FAILED',
        callbackOccurredAt: now.toISOString(),
        correlationId,
      },
      now,
    );
    const callback = await prisma.gatewayCallback.findUnique({
      where: { gatewayTransactionId: transactionId },
    });

    expect(result.status).toBe('FAILED');
    expect(callback?.payload).toMatchObject({
      callbackStatus: 'SUCCEEDED',
      authoritativeStatus: 'FAILED',
      disagreement: true,
    });
  });

  it('deduplicates an approved waiver through the inbox and settles without a gateway transaction', async () => {
    const applicantId = randomUUID();
    const eventId = randomUUID();
    const correlationId = randomUUID();
    applicants.push(applicantId);
    eventIds.push(eventId);
    correlations.push(correlationId);
    const payload = {
      applicantId,
      approvedBy: 'board-admin',
      approvedAt: now.toISOString(),
    };

    const first = await repository.applyWaiverApproval(eventId, payload, correlationId, now);
    const duplicate = await repository.applyWaiverApproval(eventId, payload, correlationId, now);

    expect(first.status).toBe('WAIVED');
    expect(duplicate.status).toBe('WAIVED');
    expect(duplicate.gatewayTransactionId).toBeNull();
    expect(await prisma.examFeePayment.count({ where: { applicantId } })).toBe(1);
    expect(await prisma.inboxMessage.count({ where: { eventId } })).toBe(1);
    expect(await prisma.outboxMessage.count({ where: { correlationId } })).toBe(1);
  });
});
