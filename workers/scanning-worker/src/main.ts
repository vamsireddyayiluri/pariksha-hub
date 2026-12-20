import {
  createLogger,
  createMinioClient,
  ensureBucket,
  loadEnv,
  registerWorkerGracefulShutdown,
  SystemClock,
} from '@parikshahub/shared';
import { z } from 'zod';
import { ScanningPrismaClient } from '@parikshahub/database/scanning';
import { MinioObjectStore } from './objectStore';
import { PrismaScanningWorkerRepository } from './repository';
import { ScanningWorker } from './worker';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  SCANNING_DATABASE_URL: z.string().url(),
  MINIO_ENDPOINT: z.string().min(1),
  MINIO_PORT: z.coerce.number().int().positive().default(9000),
  MINIO_USE_SSL: z.enum(['true', 'false']).default('false'),
  MINIO_ACCESS_KEY: z.string().min(1),
  MINIO_SECRET_KEY: z.string().min(1),
  SCANNING_BUCKET: z.string().min(1).default('sheets'),
  SCANNING_WORKER_LEASE_MS: z.coerce.number().int().positive().default(300_000),
  SCANNING_WORKER_POLL_MS: z.coerce.number().int().positive().default(1_000),
  SCANNING_WORKER_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
});

async function main(): Promise<void> {
  const env = loadEnv('scanning-worker', envSchema);
  const logger = createLogger('scanning-worker', env.LOG_LEVEL);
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
  const workerId = `scanning-worker-${process.pid}`;
  const worker = new ScanningWorker(
    new PrismaScanningWorkerRepository(prisma),
    new MinioObjectStore(minio, env.SCANNING_BUCKET),
    new SystemClock(),
    logger,
    workerId,
    {
      leaseMilliseconds: env.SCANNING_WORKER_LEASE_MS,
      pollMilliseconds: env.SCANNING_WORKER_POLL_MS,
      maxAttempts: env.SCANNING_WORKER_MAX_ATTEMPTS,
    },
  );
  registerWorkerGracefulShutdown(logger, [
    async () => {
      worker.stop();
    },
    () => prisma.$disconnect(),
  ]);
  await worker.run();
}

void main().catch((error: unknown) => {
  createLogger('scanning-worker').error({ err: error }, 'scanning worker failed to start');
  process.exitCode = 1;
});
