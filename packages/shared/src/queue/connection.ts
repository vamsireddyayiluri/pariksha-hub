import amqplib, { type ChannelModel, type Channel } from 'amqplib';
import type { Logger } from 'pino';

export interface RabbitConnection {
  model: ChannelModel;
  channel: Channel;
}

/**
 * Connects and opens one channel. No auto-reconnect in this phase (a crashed
 * connection surfaces as a thrown/emitted error and the process is expected
 * to exit and be restarted by Docker/orchestrator) -- see known issues in
 * docs/operations.md.
 */
export async function connectRabbitMQ(url: string, logger: Logger): Promise<RabbitConnection> {
  const model = await amqplib.connect(url);
  const channel = await model.createChannel();

  model.on('error', (err) => logger.error({ err }, 'rabbitmq connection error'));
  model.on('close', () => logger.warn('rabbitmq connection closed'));

  return { model, channel };
}

export async function closeRabbitMQ({ model, channel }: RabbitConnection): Promise<void> {
  await channel.close();
  await model.close();
}
