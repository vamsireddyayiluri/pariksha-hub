import { randomUUID } from 'node:crypto';
import type { Channel } from 'amqplib';
import { EVENTS_EXCHANGE } from '@parikshahub/config';
import { dlqName, retryQueueName } from '@parikshahub/shared';

/**
 * Declares one ad hoc main+retry+dlq queue set, isolated per test run by a
 * random suffix, bound to the real events exchange under its own routing
 * key. Mirrors declareTopology()'s per-queue shape without touching the
 * platform's real queue names.
 */
export async function setupTestQueue(channel: Channel, prefix: string): Promise<string> {
  const queue = `${prefix}.${randomUUID()}`;
  await channel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });
  await channel.assertQueue(queue, { durable: true, autoDelete: true });
  await channel.bindQueue(queue, EVENTS_EXCHANGE, queue);
  await channel.assertQueue(retryQueueName(queue), {
    durable: true,
    autoDelete: true,
    arguments: { 'x-dead-letter-exchange': '', 'x-dead-letter-routing-key': queue },
  });
  await channel.assertQueue(dlqName(queue), { durable: true, autoDelete: true });
  return queue;
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const TEST_RABBITMQ_URL =
  process.env.RABBITMQ_URL ?? 'amqp://parikshahub:change_me_locally@localhost:5672';

export async function waitUntil(
  check: () => boolean | Promise<boolean>,
  { timeoutMs = 5000, intervalMs = 25 }: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) return;
    await delay(intervalMs);
  }
  throw new Error(`waitUntil: condition not met within ${timeoutMs}ms`);
}
