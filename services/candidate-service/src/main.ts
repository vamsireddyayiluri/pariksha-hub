import { z } from 'zod';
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
import { CandidatePrismaClient } from '@parikshahub/database/candidate';
import { PrismaCandidateRepository } from './repository';
import { createCandidateAdminRouter, createCandidateRouter } from './routes';
import { CandidateService } from './service';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  PORT: z.coerce.number().int().min(1).max(65535).optional(),
  CANDIDATE_SERVICE_PORT: z.coerce.number().int().min(1).max(65535).default(4001),
  CANDIDATE_DATABASE_URL: z.string().url(),
  RABBITMQ_URL: z.string().url(),
  DEMO_AUTH_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
});

async function main(): Promise<void> {
  const env = loadEnv('candidate-service', envSchema);
  if (env.NODE_ENV === 'production' && env.DEMO_AUTH_ENABLED) {
    throw new Error('Trusted demo authentication cannot be enabled in production');
  }

  const logger = createLogger('candidate-service', env.LOG_LEVEL);
  const clock = new SystemClock();
  const prisma = new CandidatePrismaClient({
    datasources: { db: { url: env.CANDIDATE_DATABASE_URL } },
  });
  await prisma.$connect();
  const rabbit = await connectRabbitMQConfirm(env.RABBITMQ_URL, logger);
  await declareTopology(rabbit.channel);

  const repository = new PrismaCandidateRepository(prisma);
  const service = new CandidateService(repository, clock);
  const relay = new TransactionalOutboxRelay({
    store: repository,
    channel: rabbit.channel,
    clock,
    logger,
    workerId: `candidate-outbox-${process.pid}`,
  });
  const relayAbort = new AbortController();

  const app = createServiceApp({
    serviceName: 'candidate-service',
    logger,
    readinessChecks: {
      database: async () => {
        await prisma.$queryRaw`SELECT 1`;
        return true;
      },
    },
  });
  app.use(demoAuthMiddleware({ enabled: env.DEMO_AUTH_ENABLED }));
  app.use('/applications', createCandidateRouter(service));
  app.use('/admin', createCandidateAdminRouter(service));
  registerErrorHandler(app, logger);

  const port = env.PORT ?? env.CANDIDATE_SERVICE_PORT;
  const server = app.listen(port, () => {
    logger.info({ port }, 'candidate service listening');
  });
  const relayTask = relay.run(relayAbort.signal);
  void relayTask.catch((error: unknown) => {
    logger.fatal({ err: error }, 'candidate outbox relay stopped unexpectedly');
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
  createLogger('candidate-service').error({ err: error }, 'Candidate service failed to start');
  process.exitCode = 1;
});
