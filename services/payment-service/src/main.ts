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
import { PaymentPrismaClient } from '@parikshahub/database/payment';
import { QUEUE_NAMES } from '@parikshahub/config';
import { z } from 'zod';
import { HttpPaymentGateway } from './gateway';
import { PrismaPaymentRepository } from './repository';
import { PaymentOutboxRelay } from './outboxRelay';
import { createPaymentRouter } from './routes';
import { PaymentService } from './service';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  PORT: z.coerce.number().int().min(1).max(65535).optional(),
  PAYMENT_SERVICE_PORT: z.coerce.number().int().min(1).max(65535).default(4002),
  PAYMENT_DATABASE_URL: z.string().url(),
  PAYMENT_GATEWAY_URL: z.string().url(),
  PAYMENT_GATEWAY_CALLBACK_URL: z.string().url(),
  PAYMENT_GATEWAY_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  RABBITMQ_URL: z.string().url(),
  DEMO_AUTH_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
});

async function main(): Promise<void> {
  const env = loadEnv('payment-service', envSchema);
  if (env.NODE_ENV === 'production' && env.DEMO_AUTH_ENABLED) {
    throw new Error('Trusted demo authentication cannot be enabled in production');
  }
  const logger = createLogger('payment-service', env.LOG_LEVEL);
  const clock = new SystemClock();
  const prisma = new PaymentPrismaClient({
    datasources: { db: { url: env.PAYMENT_DATABASE_URL } },
  });

  await prisma.$connect();
  const rabbit = await connectRabbitMQConfirm(env.RABBITMQ_URL, logger);
  await declareTopology(rabbit.channel);

  const repository = new PrismaPaymentRepository(prisma);
  const gateway = new HttpPaymentGateway(
    env.PAYMENT_GATEWAY_URL,
    env.PAYMENT_GATEWAY_CALLBACK_URL,
    env.PAYMENT_GATEWAY_TIMEOUT_MS,
  );
  const paymentService = new PaymentService(repository, gateway, clock);
  const relay = new PaymentOutboxRelay({
    prisma,
    channel: rabbit.channel,
    clock,
    logger,
    workerId: `payment-outbox-${process.pid}`,
  });
  const relayAbort = new AbortController();
  const consumerChannel = await rabbit.model.createChannel();
  await declareTopology(consumerChannel);
  const consumerTag = await consumeQueue({
    channel: consumerChannel,
    queue: QUEUE_NAMES.paymentWaivers,
    logger,
    onMessage: async (event) => {
      await paymentService.applyFeeWaiver(event);
    },
  });
  const app = createServiceApp({
    serviceName: 'payment-service',
    logger,
    readinessChecks: {
      database: async () => {
        await prisma.$queryRaw`SELECT 1`;
        return true;
      },
    },
  });

  const authenticate = demoAuthMiddleware({ enabled: env.DEMO_AUTH_ENABLED });
  app.use('/payments', (req, res, next) => {
    if (req.method === 'POST' && req.path === '/gateway/callback') {
      next();
      return;
    }
    authenticate(req, res, next);
  });
  app.use('/payments', createPaymentRouter(paymentService));
  registerErrorHandler(app, logger);

  const port = env.PORT ?? env.PAYMENT_SERVICE_PORT;
  const server = app.listen(port, () => {
    logger.info({ port }, 'payment service listening');
  });
  const relayTask = relay.run(relayAbort.signal);
  void relayTask.catch((error: unknown) => {
    logger.fatal({ err: error }, 'payment outbox relay stopped unexpectedly');
    server.close();
    process.exitCode = 1;
  });
  registerGracefulShutdown(server, logger, [
    async () => {
      relayAbort.abort();
      await relayTask;
    },
    async () => {
      await consumerChannel.cancel(consumerTag);
      await consumerChannel.close();
    },
    () => closeRabbitMQ(rabbit),
    () => prisma.$disconnect(),
  ]);
}

void main().catch((error: unknown) => {
  createLogger('payment-service').error({ err: error }, 'Payment service failed to start');
  process.exitCode = 1;
});
