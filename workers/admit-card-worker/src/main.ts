import { z } from 'zod';
import { MINIO_BUCKETS } from '@parikshahub/config';
import {
  createLogger,
  createMinioClient,
  ensureBucket,
  loadEnv,
  registerWorkerGracefulShutdown,
  SystemClock,
  uploadObject,
} from '@parikshahub/shared';
import { AdmitCardPrismaClient } from '@parikshahub/database/admit-card';
import { AdmitCardJobProcessor } from './processor';
import { PrismaAdmitCardWorkerRepository } from './repository';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  ADMIT_CARD_DATABASE_URL: z.string().url(),
  ADMIT_CARD_WORKER_ID: z.string().min(1).optional(),
  ADMIT_CARD_WORKER_QUEUE: z.enum(['ALL', 'URGENT', 'BULK']).default('ALL'),
  ADMIT_CARD_JOB_LEASE_MS: z.coerce.number().int().positive().default(30_000),
  ADMIT_CARD_JOB_MAX_ATTEMPTS: z.coerce.number().int().positive().default(8),
  ADMIT_CARD_WORKER_IDLE_MS: z.coerce.number().int().positive().default(250),
  MINIO_ENDPOINT: z.string().min(1),
  MINIO_PORT: z.coerce.number().int().positive().default(9000),
  MINIO_USE_SSL: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  MINIO_ACCESS_KEY: z.string().min(1),
  MINIO_SECRET_KEY: z.string().min(1),
});

async function main(): Promise<void> {
  const env = loadEnv('admit-card-worker', envSchema);
  const logger = createLogger('admit-card-worker', env.LOG_LEVEL);
  const prisma = new AdmitCardPrismaClient({
    datasources: { db: { url: env.ADMIT_CARD_DATABASE_URL } },
  });
  await prisma.$connect();
  const minio = createMinioClient({
    endPoint: env.MINIO_ENDPOINT,
    port: env.MINIO_PORT,
    useSSL: env.MINIO_USE_SSL,
    accessKey: env.MINIO_ACCESS_KEY,
    secretKey: env.MINIO_SECRET_KEY,
  });
  await ensureBucket(minio, MINIO_BUCKETS.admitCards);

  const workerId = env.ADMIT_CARD_WORKER_ID ?? `admit-card-worker-${process.pid}`;
  const processor = new AdmitCardJobProcessor({
    repository: new PrismaAdmitCardWorkerRepository(prisma),
    objectWriter: {
      upload: async (bucket, objectKey, bytes, correlationId) => {
        logger.debug({ correlationId, bucket, objectKey }, 'uploading admit-card object');
        await uploadObject(minio, bucket, objectKey, bytes);
      },
    },
    clock: new SystemClock(),
    logger,
    workerId,
    queue: env.ADMIT_CARD_WORKER_QUEUE,
    leaseMs: env.ADMIT_CARD_JOB_LEASE_MS,
    maxAttempts: env.ADMIT_CARD_JOB_MAX_ATTEMPTS,
    idleDelayMs: env.ADMIT_CARD_WORKER_IDLE_MS,
  });
  const abort = new AbortController();
  const task = processor.run(abort.signal);
  logger.info({ workerId, queue: env.ADMIT_CARD_WORKER_QUEUE }, 'admit-card worker started');

  registerWorkerGracefulShutdown(logger, [
    async () => {
      abort.abort();
      await task;
    },
    () => prisma.$disconnect(),
  ]);
  await task;
}

void main().catch((error: unknown) => {
  createLogger('admit-card-worker').error({ err: error }, 'Admit-card worker failed to start');
  process.exitCode = 1;
});
