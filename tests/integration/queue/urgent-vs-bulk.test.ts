import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pino from 'pino';
import {
  connectRabbitMQ,
  closeRabbitMQ,
  publishEvent,
  startPriorityConsumer,
  type RabbitConnection,
} from '@parikshahub/shared';
import { createEventEnvelope } from '@parikshahub/events';
import { setupTestQueue, waitUntil, TEST_RABBITMQ_URL } from './testHelpers';

const logger = pino({ level: 'silent' });

describe('urgent-ahead-of-bulk priority consumption', () => {
  let conn: RabbitConnection;

  beforeAll(async () => {
    conn = await connectRabbitMQ(TEST_RABBITMQ_URL, logger);
  });

  afterAll(async () => {
    await closeRabbitMQ(conn);
  });

  it('drains the whole urgent backlog before touching any bulk message', async () => {
    const urgentQueue = await setupTestQueue(conn.channel, 'test.urgent');
    const bulkQueue = await setupTestQueue(conn.channel, 'test.bulk');
    const processedOrder: string[] = [];

    // Publish the bulk backlog FIRST so it's already waiting when urgent work arrives.
    for (let i = 0; i < 15; i++) {
      publishEvent(
        conn.channel,
        bulkQueue,
        createEventEnvelope({
          type: 'test.bulk',
          version: 1,
          producer: 'test',
          correlationId: `bulk-${i}`,
          payload: { kind: 'bulk', index: i },
          occurredAt: new Date(),
        }),
      );
    }
    for (let i = 0; i < 5; i++) {
      publishEvent(
        conn.channel,
        urgentQueue,
        createEventEnvelope({
          type: 'test.urgent',
          version: 1,
          producer: 'test',
          correlationId: `urgent-${i}`,
          payload: { kind: 'urgent', index: i },
          occurredAt: new Date(),
        }),
      );
    }

    const consumer = startPriorityConsumer({
      channel: conn.channel,
      urgentQueue,
      bulkQueue,
      logger,
      idlePollIntervalMs: 10,
      onMessage: async (envelope) => {
        processedOrder.push((envelope.payload as { kind: string }).kind);
      },
    });

    await waitUntil(() => processedOrder.length === 20, { timeoutMs: 10_000 });
    await consumer.stop();

    const firstFive = processedOrder.slice(0, 5);
    expect(firstFive.every((kind) => kind === 'urgent')).toBe(true);
    expect(processedOrder.slice(5).every((kind) => kind === 'bulk')).toBe(true);
  }, 15_000);
});
