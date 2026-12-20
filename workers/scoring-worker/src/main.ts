import { ScoringPrismaClient } from '@parikshahub/database/scoring';
import {
  PrismaScoringRepository,
  ScoringService,
  SheetScoringIntake,
} from '@parikshahub/scoring-service';
import {
  createLogger,
  loadEnv,
  SystemClock,
} from '@parikshahub/shared';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  SCORING_DATABASE_URL: z.string().url(),
  SCORING_WORKER_ID: z.string().trim().min(1).default(`scoring-worker-${process.pid}`),
  SCORING_WORKER_POLL_MS: z.coerce.number().int().min(25).default(250),
  SCORING_WORKER_LEASE_MS: z.coerce.number().int().positive().default(60_000),
  SCORING_WORKER_BATCH_SIZE: z.coerce.number().int().positive().max(1000).default(250),
});

function wait(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function main(): Promise<void> {
  const env = loadEnv('scoring-worker', envSchema);
  const logger = createLogger('scoring-worker', env.LOG_LEVEL);
  const prisma = new ScoringPrismaClient({
    datasources: { db: { url: env.SCORING_DATABASE_URL } },
  });
  const clock = new SystemClock();
  const service = new ScoringService(new PrismaScoringRepository(prisma), clock);
  const sheetIntake = new SheetScoringIntake(prisma, clock, logger);
  await prisma.$connect();
  const abort = new AbortController();
  let activeJob: Promise<boolean> | null = null;
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    abort.abort();
    logger.info({ signal }, 'scoring worker graceful shutdown started');
    try {
      if (activeJob) await activeJob;
    } catch (error) {
      logger.error({ err: error }, 'active rescore job failed during shutdown');
    }
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  logger.info({ workerId: env.SCORING_WORKER_ID }, 'scoring worker started');
  while (!abort.signal.aborted) {
    try {
      activeJob = sheetIntake.processOne(
        env.SCORING_WORKER_ID,
        env.SCORING_WORKER_LEASE_MS,
      );
      const processed = await activeJob;
      activeJob = null;
      if (processed) continue;
      activeJob = service.claimAndProcessOne({
        workerId: env.SCORING_WORKER_ID,
        leaseMs: env.SCORING_WORKER_LEASE_MS,
        normalizationBatchSize: env.SCORING_WORKER_BATCH_SIZE,
      });
      const rescored = await activeJob;
      activeJob = null;
      if (!rescored) await wait(env.SCORING_WORKER_POLL_MS, abort.signal);
    } catch (error) {
      activeJob = null;
      logger.error(
        { err: error, workerId: env.SCORING_WORKER_ID },
        'rescore job failed and was compensated; continuing',
      );
      await wait(env.SCORING_WORKER_POLL_MS, abort.signal);
    }
  }
}

void main().catch((error: unknown) => {
  createLogger('scoring-worker').error({ err: error }, 'scoring worker failed to start');
  process.exitCode = 1;
});
