import {
  closeRabbitMQ,
  connectRabbitMQConfirm,
  createLogger,
  createServiceApp,
  declareTopology,
  demoAuthMiddleware,
  loadEnv,
  registerErrorHandler,
  registerGracefulShutdown,
  SystemClock,
  TransactionalOutboxRelay,
} from '@parikshahub/shared';
import { AllocationPrismaClient } from '@parikshahub/database/allocation';
import { z } from 'zod';
import { PrismaAllocationOutboxStore } from './outboxStore';
import { HttpCandidatePopulationClient } from './candidateClient';
import { PrismaAllocationRepository } from './repository';
import { createAllocationRouter } from './routes';
import { AllocationService } from './service';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  PORT: z.coerce.number().int().min(1).max(65535).optional(),
  ALLOCATION_SERVICE_PORT: z.coerce.number().int().min(1).max(65535).default(4003),
  ALLOCATION_DATABASE_URL: z.string().url(),
  RABBITMQ_URL: z.string().url(),
  CANDIDATE_SERVICE_URL: z.string().url().default('http://localhost:4001'),
  CANDIDATE_SERVICE_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  DEMO_AUTH_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
});

async function main(): Promise<void> {
  const env = loadEnv('allocation-service', envSchema);
  if (env.NODE_ENV === 'production' && env.DEMO_AUTH_ENABLED) {
    throw new Error('Trusted demo authentication cannot be enabled in production');
  }
  const logger = createLogger('allocation-service', env.LOG_LEVEL);
  const prisma = new AllocationPrismaClient({
    datasources: { db: { url: env.ALLOCATION_DATABASE_URL } },
  });
  await prisma.$connect();
  const rabbit = await connectRabbitMQConfirm(env.RABBITMQ_URL, logger);
  await declareTopology(rabbit.channel);

  const clock = new SystemClock();
  const service = new AllocationService(
    new PrismaAllocationRepository(prisma),
    clock,
    new HttpCandidatePopulationClient(env.CANDIDATE_SERVICE_URL, env.CANDIDATE_SERVICE_TIMEOUT_MS),
  );
  const relayAbort = new AbortController();
  const relay = new TransactionalOutboxRelay({
    store: new PrismaAllocationOutboxStore(prisma),
    channel: rabbit.channel,
    clock,
    logger,
    workerId: `allocation-outbox-${process.pid}`,
  });
  const app = createServiceApp({
    serviceName: 'allocation-service',
    logger,
    readinessChecks: {
      database: async () => {
        await prisma.$queryRaw`SELECT 1`;
        return true;
      },
    },
  });
  app.use(demoAuthMiddleware({ enabled: env.DEMO_AUTH_ENABLED }));
  app.use('/allocations', createAllocationRouter(service));
  registerErrorHandler(app, logger);

  const port = env.PORT ?? env.ALLOCATION_SERVICE_PORT;
  const server = app.listen(port, () => {
    logger.info({ port }, 'allocation service listening');
  });
  const relayTask = relay.run(relayAbort.signal);
  void relayTask.catch((error: unknown) => {
    logger.fatal({ err: error }, 'allocation outbox relay stopped unexpectedly');
    server.close();
    process.exitCode = 1;
  });
  registerGracefulShutdown(server, logger, [
    async () => {
      relayAbort.abort();
      await relayTask;
    },
    () => closeRabbitMQ(rabbit),
    () => prisma.$disconnect(),
  ]);
}

void main().catch((error: unknown) => {
  createLogger('allocation-service').error({ err: error }, 'allocation service failed to start');
  process.exitCode = 1;
});
