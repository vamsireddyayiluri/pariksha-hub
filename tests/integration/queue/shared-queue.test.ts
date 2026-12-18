import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pino from 'pino';
import {
  connectRabbitMQ,
  closeRabbitMQ,
  consumeQueue,
  publishEvent,
  type RabbitConnection,
} from '@parikshahub/shared';
import { createEventEnvelope } from '@parikshahub/events';
import { setupTestQueue, waitUntil, TEST_RABBITMQ_URL } from './testHelpers';

const logger = pino({ level: 'silent' });

describe('two worker instances sharing one queue', () => {
  let publisherConn: RabbitConnection;
  let workerAConn: RabbitConnection;
  let workerBConn: RabbitConnection;

  beforeAll(async () => {
    publisherConn = await connectRabbitMQ(TEST_RABBITMQ_URL, logger);
    workerAConn = await connectRabbitMQ(TEST_RABBITMQ_URL, logger);
    workerBConn = await connectRabbitMQ(TEST_RABBITMQ_URL, logger);
  });

  afterAll(async () => {
    await closeRabbitMQ(publisherConn);
    await closeRabbitMQ(workerAConn);
    await closeRabbitMQ(workerBConn);
  });

  it('every message is processed exactly once, split across both consumers, none lost or duplicated', async () => {
    const queue = await setupTestQueue(publisherConn.channel, 'test.shared-queue');
    const totalMessages = 40;
    const processedByWorker: Record<string, number[]> = { A: [], B: [] };

    await consumeQueue({
      channel: workerAConn.channel,
      queue,
      logger,
      prefetch: 1,
      onMessage: async (envelope) => {
        processedByWorker.A.push((envelope.payload as { index: number }).index);
      },
    });
    await consumeQueue({
      channel: workerBConn.channel,
      queue,
      logger,
      prefetch: 1,
      onMessage: async (envelope) => {
        processedByWorker.B.push((envelope.payload as { index: number }).index);
      },
    });

    for (let i = 0; i < totalMessages; i++) {
      const envelope = createEventEnvelope({
        type: 'test.shared-queue',
        version: 1,
        producer: 'test',
        correlationId: `corr-${i}`,
        payload: { index: i },
        occurredAt: new Date(),
      });
      publishEvent(publisherConn.channel, queue, envelope);
    }

    await waitUntil(
      () => processedByWorker.A.length + processedByWorker.B.length === totalMessages,
      { timeoutMs: 10_000 },
    );

    const allIndices = [...processedByWorker.A, ...processedByWorker.B].sort((a, b) => a - b);
    expect(allIndices).toEqual(Array.from({ length: totalMessages }, (_, i) => i));
    expect(processedByWorker.A.length).toBeGreaterThan(0);
    expect(processedByWorker.B.length).toBeGreaterThan(0);
  }, 15_000);
});
