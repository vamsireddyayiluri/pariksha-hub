import {
  createLogger,
  loadEnv,
  registerWorkerGracefulShutdown,
  SystemClock,
} from '@parikshahub/shared';
import { PrismaAllocationRepository } from '@parikshahub/allocation-service';
import { AllocationPrismaClient } from '@parikshahub/database/allocation';
import { z } from 'zod';
import { AllocationJobProcessor } from './processor';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  ALLOCATION_DATABASE_URL: z.string().url(),
  ALLOCATION_WORKER_ID: z.string().min(1).optional(),
  ALLOCATION_JOB_LEASE_MS: z.coerce.number().int().positive().default(30_000),
  ALLOCATION_JOB_MAX_ATTEMPTS: z.coerce.number().int().positive().default(8),
});

async function main(): Promise<void> {
  const env = loadEnv('allocation-worker', envSchema);
  const logger = createLogger('allocation-worker', env.LOG_LEVEL);
  const prisma = new AllocationPrismaClient({
    datasources: { db: { url: env.ALLOCATION_DATABASE_URL } },
  });
  await prisma.$connect();

  const workerId = env.ALLOCATION_WORKER_ID ?? `allocation-worker-${process.pid}`;
  const processor = new AllocationJobProcessor({
    repository: new PrismaAllocationRepository(prisma),
    clock: new SystemClock(),
    logger,
    workerId,
    leaseMs: env.ALLOCATION_JOB_LEASE_MS,
    maxAttempts: env.ALLOCATION_JOB_MAX_ATTEMPTS,
  });
  const abort = new AbortController();
  const task = processor.run(abort.signal);
  logger.info({ workerId }, 'allocation worker started');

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
  createLogger('allocation-worker').error({ err: error }, 'allocation worker failed to start');
  process.exitCode = 1;
});
