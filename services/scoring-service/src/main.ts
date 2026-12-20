import { ScoringPrismaClient } from '@parikshahub/database/scoring';
import {
  closeRabbitMQ,
  connectRabbitMQConfirm,
  consumeQueue,
  createLogger,
  createServiceApp,
  declareTopology,
  demoAuthMiddleware,
  loadEnv,
  registerErrorHandler,
  registerGracefulShutdown,
  SystemClock,
} from '@parikshahub/shared';
import { z } from 'zod';
import { ScoringOutboxRelay } from './outboxRelay';
import { PrismaScoringRepository } from './repository';
import { createScoringRouter } from './routes';
import { ScoringService } from './service';
import { SheetScoringIntake } from './sheetIntake';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  PORT: z.coerce.number().int().min(1).max(65535).optional(),
  SCORING_SERVICE_PORT: z.coerce.number().int().min(1).max(65535).default(4006),
  SCORING_DATABASE_URL: z.string().url(),
  RABBITMQ_URL: z.string().url(),
  DEMO_AUTH_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
});

async function main(): Promise<void> {
  const env = loadEnv('scoring-service', envSchema);
  if (env.NODE_ENV === 'production' && env.DEMO_AUTH_ENABLED) {
    throw new Error('Trusted demo authentication cannot be enabled in production');
  }
  const logger = createLogger('scoring-service', env.LOG_LEVEL);
  const clock = new SystemClock();
  const prisma = new ScoringPrismaClient({
    datasources: { db: { url: env.SCORING_DATABASE_URL } },
  });
  await prisma.$connect();
  const rabbit = await connectRabbitMQConfirm(env.RABBITMQ_URL, logger);
  await declareTopology(rabbit.channel);

  const repository = new PrismaScoringRepository(prisma);
  const service = new ScoringService(repository, clock);
  const sheetIntake = new SheetScoringIntake(prisma, clock, logger);
  const consumerTag = await consumeQueue({
    channel: rabbit.channel,
    queue: sheetIntake.queueName,
    logger,
    prefetch: 20,
    onMessage: async (envelope) => {
      await sheetIntake.consume(envelope);
    },
  });
  const relay = new ScoringOutboxRelay({
    prisma,
    channel: rabbit.channel,
    clock,
    logger,
    workerId: `scoring-outbox-${process.pid}`,
  });
  const app = createServiceApp({
    serviceName: 'scoring-service',
    logger,
    readinessChecks: {
      database: async () => {
        await prisma.$queryRaw`SELECT 1`;
        return true;
      },
    },
  });
  app.use(demoAuthMiddleware({ enabled: env.DEMO_AUTH_ENABLED }));
  app.use('/scoring', createScoringRouter(service));
  registerErrorHandler(app, logger);

  const port = env.PORT ?? env.SCORING_SERVICE_PORT;
  const server = app.listen(port, () => {
    logger.info({ port }, 'scoring service listening');
  });
  const relayAbort = new AbortController();
  const relayTask = relay.run(relayAbort.signal);
  void relayTask.catch((error: unknown) => {
    logger.fatal({ err: error }, 'scoring outbox relay stopped unexpectedly');
    server.close();
    process.exitCode = 1;
  });
  registerGracefulShutdown(server, logger, [
    async () => {
      relayAbort.abort();
      await relayTask;
    },
    async () => {
      await rabbit.channel.cancel(consumerTag);
    },
    () => closeRabbitMQ(rabbit),
    () => prisma.$disconnect(),
  ]);
}

void main().catch((error: unknown) => {
  createLogger('scoring-service').error({ err: error }, 'scoring service failed to start');
  process.exitCode = 1;
});
