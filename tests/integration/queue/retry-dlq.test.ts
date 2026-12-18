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

describe('retry and DLQ (real RabbitMQ via docker compose)', () => {
  let conn: RabbitConnection;

  beforeAll(async () => {
    conn = await connectRabbitMQ(TEST_RABBITMQ_URL, logger);
  });

  afterAll(async () => {
    await closeRabbitMQ(conn);
  });

  it('a message whose handler always fails lands in the DLQ after maxAttempts', async () => {
    const queue = await setupTestQueue(conn.channel, 'test.always-fails');
    let attempts = 0;

    await consumeQueue({
      channel: conn.channel,
      queue,
      logger,
      maxAttempts: 2,
      baseDelayMs: 20,
      onMessage: async () => {
        attempts += 1;
        throw new Error('handler always fails');
      },
    });

    const envelope = createEventEnvelope({
      type: 'test.always-fails',
      version: 1,
      producer: 'test',
      correlationId: 'corr-1',
      payload: { n: 1 },
      occurredAt: new Date(),
    });
    publishEvent(conn.channel, queue, envelope);

    await waitUntil(
      async () => {
        const msg = await conn.channel.get(`${queue}.dlq`, { noAck: false });
        if (msg) {
          conn.channel.ack(msg);
          return true;
        }
        return false;
      },
      { timeoutMs: 5000 },
    );

    expect(attempts).toBe(2);
  }, 10_000);

  it('a message that succeeds on the second attempt never reaches the DLQ', async () => {
    const queue = await setupTestQueue(conn.channel, 'test.succeeds-eventually');
    let attempts = 0;
    let succeeded = false;

    await consumeQueue({
      channel: conn.channel,
      queue,
      logger,
      maxAttempts: 5,
      baseDelayMs: 20,
      onMessage: async () => {
        attempts += 1;
        if (attempts < 2) throw new Error('fails once');
        succeeded = true;
      },
    });

    const envelope = createEventEnvelope({
      type: 'test.succeeds-eventually',
      version: 1,
      producer: 'test',
      correlationId: 'corr-2',
      payload: { n: 1 },
      occurredAt: new Date(),
    });
    publishEvent(conn.channel, queue, envelope);

    await waitUntil(() => succeeded, { timeoutMs: 5000 });

    const dlqMsg = await conn.channel.get(`${queue}.dlq`, { noAck: false });
    expect(dlqMsg).toBe(false);
    expect(attempts).toBe(2);
  }, 10_000);
});
