import { randomUUID } from 'node:crypto';
import { EVENTS_EXCHANGE } from '@parikshahub/config';
import { PaymentPrismaClient } from '@parikshahub/database/payment';
import { eventEnvelopeSchema } from '@parikshahub/events';
import { createLogger, FixedClock, connectRabbitMQConfirm, declareTopology } from '@parikshahub/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PaymentGatewaySimulator,
  type GatewayFaults,
} from '../../simulators/payment-gateway/src/gateway';
import { PaymentService } from '../../services/payment-service/src/service';
import { PaymentOutboxRelay } from '../../services/payment-service/src/outboxRelay';
import { PrismaPaymentRepository } from '../../services/payment-service/src/repository';

const databaseUrl = process.env.PAYMENT_DATABASE_URL;
const rabbitUrl = process.env.RABBITMQ_URL;
if (!databaseUrl || !rabbitUrl) {
  throw new Error('PAYMENT_DATABASE_URL and RABBITMQ_URL are required for Scenario 1');
}

const seed = Number(process.env.SCENARIO_SEED ?? '1');
const prisma = new PaymentPrismaClient({ datasources: { db: { url: databaseUrl } } });
const logger = createLogger('scenario-01-payment', 'silent');
const initialClockTime = new Date('2026-12-19T00:00:00.000Z');
const clock = new FixedClock(initialClockTime);
const correlations: string[] = [];
const applicants: string[] = [];
let rabbit: Awaited<ReturnType<typeof connectRabbitMQConfirm>> | undefined;
let queueName: string | undefined;

describe('Scenario 1 — timeout, duplicate and late payment callbacks', () => {
  beforeAll(async () => {
    console.warn(`Scenario 1 seed: ${seed}`);
    await prisma.$connect();
    rabbit = await connectRabbitMQConfirm(rabbitUrl, logger);
    await declareTopology(rabbit.channel);
    const queue = await rabbit.channel.assertQueue('', { exclusive: true, autoDelete: true });
    queueName = queue.queue;
    await rabbit.channel.bindQueue(
      queueName,
      EVENTS_EXCHANGE,
      'payment.exam-fee-status-changed',
    );
  });

  beforeEach(() => {
    clock.set(initialClockTime);
  });

  afterEach(async () => {
    await prisma.$transaction(async (tx) => {
      if (correlations.length > 0) {
        await tx.outboxMessage.deleteMany({ where: { correlationId: { in: correlations } } });
      }
      if (applicants.length > 0) {
        await tx.gatewayCallback.deleteMany({
          where: {
            gatewayTransactionId: {
              in: applicants.map((id) => `gateway-${id}`),
            },
          },
        });
        await tx.examFeePayment.deleteMany({ where: { applicantId: { in: applicants } } });
      }
    });
    correlations.length = 0;
    applicants.length = 0;
  });

  afterAll(async () => {
    if (rabbit) {
      if (queueName) {
        await rabbit.channel.deleteQueue(queueName);
      }
      await rabbit.channel.close();
      await rabbit.model.close();
    }
    await prisma.$disconnect();
  });

  it('retains a committed outbox event and publishes it after a simulated crash before publish', async () => {
    if (!rabbit || !queueName) {
      throw new Error('Scenario 1 integration setup did not complete');
    }
    const applicantId = randomUUID();
    const transactionId = `gateway-${applicantId}`;
    const correlationId = randomUUID();
    applicants.push(applicantId);
    correlations.push(correlationId);
    const repository = new PrismaPaymentRepository(prisma);

    const payment = await repository.getOrCreateExamFee(applicantId, clock.now());
    await repository.reconcileCallback(
      {
        paymentId: payment.id,
        gatewayTransactionId: transactionId,
        callbackStatus: 'SUCCEEDED',
        authoritativeStatus: 'SUCCEEDED',
        callbackOccurredAt: clock.now().toISOString(),
        correlationId,
      },
      clock.now(),
    );
    const committedEvent = await prisma.outboxMessage.findFirst({
      where: { correlationId },
    });
    expect(committedEvent).not.toBeNull();

    const relay = new PaymentOutboxRelay({
      prisma,
      channel: rabbit.channel,
      clock,
      logger,
      workerId: `scenario-${seed}-${randomUUID()}`,
      batchSize: 1,
    });
    let receivedEventId: string | null = null;
    for (let attempt = 0; attempt < 100 && receivedEventId !== committedEvent?.eventId; attempt += 1) {
      await relay.publishBatch();
      const message = await rabbit.channel.get(queueName, { noAck: false });
      if (message) {
        const envelope: unknown = JSON.parse(message.content.toString());
        const parsed = eventEnvelopeSchema.safeParse(envelope);
        if (parsed.success && parsed.data.eventId === committedEvent?.eventId) {
          receivedEventId = parsed.data.eventId;
        }
        rabbit.channel.ack(message);
      }
    }

    expect(receivedEventId).toBe(committedEvent?.eventId);
    const published = await prisma.outboxMessage.findUnique({
      where: { id: committedEvent?.id },
    });
    expect(published?.publishedAt).not.toBeNull();
  });

  it('creates one payment and one gateway charge for concurrent pay requests', async () => {
    const applicantId = randomUUID();
    applicants.push(applicantId);
    const correlationId = randomUUID();
    correlations.push(correlationId);
    const transactionId = `gateway-${applicantId}`;
    const makeId = vi.fn(() => transactionId);
    const simulator = createGateway({
      createResponseDelayMs: 0,
      createTimeoutMs: 5_000,
      callbackDelayMs: 3_600_000,
      duplicateCallback: false,
      duplicateCallbackDelayMs: 3_600_000,
      callbackStatus: 'SUCCEEDED',
      queryStatus: 'SUCCEEDED',
    }, makeId);
    const service = createPaymentService(simulator);

    const results = await Promise.all([
      service.createExamFee(applicantId, correlationId),
      service.createExamFee(applicantId, correlationId),
    ]);

    expect(makeId).toHaveBeenCalledTimes(1);
    expect(results[0]?.payment.id).toBe(results[1]?.payment.id);
    expect(await prisma.examFeePayment.count({ where: { applicantId } })).toBe(1);
  });

  it('leaves a timed-out payment pending, then settles from query status and ignores a callback an hour later', async () => {
    const applicantId = randomUUID();
    applicants.push(applicantId);
    const correlationId = randomUUID();
    correlations.push(correlationId);
    const transactionId = `gateway-${applicantId}`;
    const simulator = createGateway(
      {
        createResponseDelayMs: 100,
        createTimeoutMs: 10,
        callbackDelayMs: 3_600_000,
        duplicateCallback: true,
        duplicateCallbackDelayMs: 3_600_000,
        callbackStatus: 'FAILED',
        queryStatus: 'SUCCEEDED',
      },
      () => transactionId,
    );
    const service = createPaymentService(simulator);

    await expect(service.createExamFee(applicantId, correlationId)).rejects.toMatchObject({
      code: 'TIMEOUT',
    });
    const pending = await prisma.examFeePayment.findUnique({
      where: { applicantId_feeType: { applicantId, feeType: 'EXAM' } },
    });
    expect(pending?.status).toBe('PENDING');

    const callback = {
      paymentId: pending?.id ?? '',
      gatewayTransactionId: transactionId,
      status: 'FAILED' as const,
      createdAt: clock.now().toISOString(),
    };
    const settled = await service.handleGatewayCallback(callback, correlationId);
    expect(settled.status).toBe('SUCCEEDED');

    clock.advance(3_600_000);
    const updatedAtBeforeDuplicate = settled.updatedAt;
    const duplicate = await service.handleGatewayCallback(callback, correlationId);
    expect(duplicate.status).toBe('SUCCEEDED');
    expect(duplicate.updatedAt).toEqual(updatedAtBeforeDuplicate);
    expect(await prisma.outboxMessage.count({ where: { correlationId } })).toBe(1);
  });
});

function createGateway(
  faults: GatewayFaults,
  nextId: () => string,
): PaymentGatewaySimulator {
  return new PaymentGatewaySimulator(
    faults,
    clock,
    { sleep: async () => undefined },
    nextId,
    async () => undefined,
  );
}

function createPaymentService(simulator: PaymentGatewaySimulator): PaymentService {
  const gateway = {
    createPayment: async (request: {
      paymentId: string;
      amountPaise: number;
      correlationId: string;
    }) => {
      const result = await simulator.create({
        idempotencyKey: request.paymentId,
        amountPaise: request.amountPaise,
        correlationId: request.correlationId,
        callbackUrl: 'http://localhost:4002/payments/gateway/callback',
      });
      return {
        gatewayTransactionId: result.gatewayTransactionId,
        checkoutUrl: `http://localhost:4010/checkout/${result.gatewayTransactionId}`,
      };
    },
    queryStatus: async (gatewayTransactionId: string) => simulator.query(gatewayTransactionId),
  };
  return new PaymentService(new PrismaPaymentRepository(prisma), gateway, clock);
}
