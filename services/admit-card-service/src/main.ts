import { z } from 'zod';
import {
  closeRabbitMQ,
  connectRabbitMQConfirm,
  createLogger,
  createServiceApp,
  declareTopology,
  createMinioClient,
  demoAuthMiddleware,
  ensureBucket,
  loadEnv,
  registerErrorHandler,
  registerGracefulShutdown,
  SystemClock,
  TransactionalOutboxRelay,
} from '@parikshahub/shared';
import { AdmitCardPrismaClient } from '@parikshahub/database/admit-card';
import { PrismaAdmitCardOutboxStore } from './outboxStore';
import { PrismaAdmitCardRepository } from './repository';
import { createAdmitCardRouter } from './routes';
import { AdmitCardService } from './service';
import { MinioAdmitCardObjectStore } from './objectStore';
import { MINIO_BUCKETS } from '@parikshahub/config';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  PORT: z.coerce.number().int().min(1).max(65535).optional(),
  ADMIT_CARD_SERVICE_PORT: z.coerce.number().int().min(1).max(65535).default(4004),
  ADMIT_CARD_DATABASE_URL: z.string().url(),
  RABBITMQ_URL: z.string().url(),
  DEMO_AUTH_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  MINIO_ENDPOINT: z.string().min(1),
  MINIO_PORT: z.coerce.number().int().positive().default(9000),
  MINIO_USE_SSL: z.enum(['true', 'false']).default('false'),
  MINIO_ACCESS_KEY: z.string().min(1),
  MINIO_SECRET_KEY: z.string().min(1),
});

async function main(): Promise<void> {
  const env = loadEnv('admit-card-service', envSchema);
  if (env.NODE_ENV === 'production' && env.DEMO_AUTH_ENABLED) {
    throw new Error('Trusted demo authentication cannot be enabled in production');
  }
  const logger = createLogger('admit-card-service', env.LOG_LEVEL);
  const prisma = new AdmitCardPrismaClient({
    datasources: { db: { url: env.ADMIT_CARD_DATABASE_URL } },
  });
  await prisma.$connect();
  const minio = createMinioClient({
    endPoint: env.MINIO_ENDPOINT,
    port: env.MINIO_PORT,
    useSSL: env.MINIO_USE_SSL === 'true',
    accessKey: env.MINIO_ACCESS_KEY,
    secretKey: env.MINIO_SECRET_KEY,
  });
  await ensureBucket(minio, MINIO_BUCKETS.admitCards);
  const rabbit = await connectRabbitMQConfirm(env.RABBITMQ_URL, logger);
  await declareTopology(rabbit.channel);

  const repository = new PrismaAdmitCardRepository(prisma);
  const clock = new SystemClock();
  const service = new AdmitCardService(
    repository,
    new MinioAdmitCardObjectStore(minio, MINIO_BUCKETS.admitCards),
    clock,
  );
  const relayAbort = new AbortController();
  const relay = new TransactionalOutboxRelay({
    store: new PrismaAdmitCardOutboxStore(prisma),
    channel: rabbit.channel,
    clock,
    logger,
    workerId: `admit-card-outbox-${process.pid}`,
  });
  const app = createServiceApp({
    serviceName: 'admit-card-service',
    logger,
    readinessChecks: {
      database: async () => {
        await prisma.$queryRaw`SELECT 1`;
        return true;
      },
    },
  });
  const authenticate = demoAuthMiddleware({ enabled: env.DEMO_AUTH_ENABLED });
  app.use('/admit-cards', (req, res, next) => {
    if (req.method === 'GET' && /^\/verify\/[a-f0-9]{64}$/.test(req.path)) {
      next();
      return;
    }
    authenticate(req, res, next);
  });
  app.use('/admit-cards', createAdmitCardRouter(service));
  registerErrorHandler(app, logger);

  const port = env.PORT ?? env.ADMIT_CARD_SERVICE_PORT;
  const server = app.listen(port, () => {
    logger.info({ port }, 'admit-card service listening');
  });
  const relayTask = relay.run(relayAbort.signal);
  void relayTask.catch((error: unknown) => {
    logger.fatal({ err: error }, 'admit-card outbox relay stopped unexpectedly');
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
  createLogger('admit-card-service').error({ err: error }, 'Admit-card service failed to start');
  process.exitCode = 1;
});
