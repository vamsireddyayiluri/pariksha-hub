import {
  closeRabbitMQ,
  connectRabbitMQConfirm,
  createLogger,
  createMinioClient,
  createServiceApp,
  declareTopology,
  demoAuthMiddleware,
  ensureBucket,
  loadEnv,
  registerErrorHandler,
  registerGracefulShutdown,
  SystemClock,
  TransactionalOutboxRelay,
} from '@parikshahub/shared';
import { z } from 'zod';
import { ScanningPrismaClient } from '@parikshahub/database/scanning';
import { MinioObjectStore } from './objectStore';
import { PrismaScanningOutboxStore } from './outboxStore';
import { PrismaScanningRepository } from './repository';
import { createScanningRouter } from './routes';
import { ScanningService } from './service';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  PORT: z.coerce.number().int().min(1).max(65535).optional(),
  SCANNING_SERVICE_PORT: z.coerce.number().int().min(1).max(65535).default(4005),
  SCANNING_DATABASE_URL: z.string().url(),
  RABBITMQ_URL: z.string().url(),
  MINIO_ENDPOINT: z.string().min(1),
  MINIO_PORT: z.coerce.number().int().positive().default(9000),
  MINIO_USE_SSL: z.enum(['true', 'false']).default('false'),
  MINIO_ACCESS_KEY: z.string().min(1),
  MINIO_SECRET_KEY: z.string().min(1),
  SCANNING_BUCKET: z.string().min(1).default('sheets'),
  DEMO_AUTH_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
});

async function main(): Promise<void> {
  const env = loadEnv('scanning-service', envSchema);
  if (env.NODE_ENV === 'production' && env.DEMO_AUTH_ENABLED) {
    throw new Error('Trusted demo authentication cannot be enabled in production');
  }
  const logger = createLogger('scanning-service', env.LOG_LEVEL);
  const prisma = new ScanningPrismaClient({
    datasources: { db: { url: env.SCANNING_DATABASE_URL } },
  });
  const minio = createMinioClient({
    endPoint: env.MINIO_ENDPOINT,
    port: env.MINIO_PORT,
    useSSL: env.MINIO_USE_SSL === 'true',
    accessKey: env.MINIO_ACCESS_KEY,
    secretKey: env.MINIO_SECRET_KEY,
  });
  await prisma.$connect();
  await ensureBucket(minio, env.SCANNING_BUCKET);
  const rabbit = await connectRabbitMQConfirm(env.RABBITMQ_URL, logger);
  await declareTopology(rabbit.channel);

  const clock = new SystemClock();
  const service = new ScanningService(
    new PrismaScanningRepository(prisma),
    new MinioObjectStore(minio, env.SCANNING_BUCKET),
    clock,
  );
  const relayAbort = new AbortController();
  const relay = new TransactionalOutboxRelay({
    store: new PrismaScanningOutboxStore(prisma),
    channel: rabbit.channel,
    clock,
    logger,
    workerId: `scanning-outbox-${process.pid}`,
  });
  const app = createServiceApp({
    serviceName: 'scanning-service',
    logger,
    readinessChecks: {
      database: async () => {
        await prisma.$queryRaw`SELECT 1`;
        return true;
      },
    },
  });
  app.use(demoAuthMiddleware({ enabled: env.DEMO_AUTH_ENABLED }));
  app.use('/scanning', createScanningRouter(service));
  registerErrorHandler(app, logger);

  const port = env.PORT ?? env.SCANNING_SERVICE_PORT;
  const server = app.listen(port, () => {
    logger.info({ port }, 'scanning service listening');
  });
  const relayTask = relay.run(relayAbort.signal);
  void relayTask.catch((error: unknown) => {
    logger.fatal({ err: error }, 'scanning outbox relay stopped unexpectedly');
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
  createLogger('scanning-service').error({ err: error }, 'scanning service failed to start');
  process.exitCode = 1;
});
