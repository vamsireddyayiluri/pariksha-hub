import {
  createLogger,
  createServiceApp,
  ExternalServiceError,
  loadEnv,
  ok,
  registerErrorHandler,
  registerGracefulShutdown,
  SystemClock,
  ValidationError,
} from '@parikshahub/shared';
import type { Request } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  PaymentGatewaySimulator,
  type GatewayCallback,
  type GatewayFaults,
  type GatewayScheduler,
  type GatewayStatus,
} from './gateway';

const statusSchema = z.enum(['PENDING', 'SUCCEEDED', 'FAILED']);

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).optional(),
  PAYMENT_GATEWAY_SIMULATOR_PORT: z.coerce.number().int().min(1).max(65535).default(4010),
  PAYMENT_GATEWAY_PUBLIC_URL: z.string().url().optional(),
  LOG_LEVEL: z.string().default('info'),
  PAYMENT_GATEWAY_CREATE_RESPONSE_DELAY_MS: z.coerce.number().int().nonnegative().default(0),
  PAYMENT_GATEWAY_CREATE_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  PAYMENT_GATEWAY_CALLBACK_DELAY_MS: z.coerce.number().int().nonnegative().default(0),
  PAYMENT_GATEWAY_DUPLICATE_CALLBACK: z.enum(['true', 'false']).default('false'),
  PAYMENT_GATEWAY_DUPLICATE_DELAY_MS: z.coerce.number().int().nonnegative().default(3_600_000),
  PAYMENT_GATEWAY_CALLBACK_STATUS: statusSchema.default('SUCCEEDED'),
  PAYMENT_GATEWAY_QUERY_STATUS: statusSchema.default('SUCCEEDED'),
});

const createRequestSchema = z.object({
  paymentId: z.string().uuid(),
  amountPaise: z.number().int().positive(),
  callbackUrl: z.string().url(),
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function deliverCallback(
  callback: GatewayCallback,
  callbackUrl: string,
  logger: ReturnType<typeof createLogger>,
): Promise<void> {
  const log = logger.child({ correlationId: callback.correlationId });
  try {
    const response = await fetch(callbackUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-correlation-id': callback.correlationId,
      },
      body: JSON.stringify(callback),
    });
    if (!response.ok) {
      throw new ExternalServiceError('Payment service', { statusCode: response.status });
    }
  } catch (error) {
    log.error(
      { err: error, gatewayTransactionId: callback.gatewayTransactionId },
      'callback delivery failed',
    );
    throw error;
  }
}

async function main(): Promise<void> {
  const env = loadEnv('payment-gateway-simulator', envSchema);
  const logger = createLogger('payment-gateway-simulator', env.LOG_LEVEL);
  const faults: GatewayFaults = {
    createResponseDelayMs: env.PAYMENT_GATEWAY_CREATE_RESPONSE_DELAY_MS,
    createTimeoutMs: env.PAYMENT_GATEWAY_CREATE_TIMEOUT_MS,
    callbackDelayMs: env.PAYMENT_GATEWAY_CALLBACK_DELAY_MS,
    duplicateCallback: env.PAYMENT_GATEWAY_DUPLICATE_CALLBACK === 'true',
    duplicateCallbackDelayMs: env.PAYMENT_GATEWAY_DUPLICATE_DELAY_MS,
    callbackStatus: env.PAYMENT_GATEWAY_CALLBACK_STATUS,
    queryStatus: env.PAYMENT_GATEWAY_QUERY_STATUS,
  };
  const scheduler: GatewayScheduler = { sleep };
  const publicUrl = (
    env.PAYMENT_GATEWAY_PUBLIC_URL ??
    `http://localhost:${env.PORT ?? env.PAYMENT_GATEWAY_SIMULATOR_PORT}`
  ).replace(/\/$/, '');
  const gateway = new PaymentGatewaySimulator(
    faults,
    new SystemClock(),
    scheduler,
    () => `gateway-${randomUUID()}`,
    (callback, callbackUrl) => deliverCallback(callback, callbackUrl, logger),
  );
  const app = createServiceApp({ serviceName: 'payment-gateway-simulator', logger });

  app.post('/transactions', async (req: Request<ParamsDictionary, unknown, unknown>, res, next) => {
    const parsed = createRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      next(new ValidationError('Invalid payment-gateway create request', parsed.error.flatten()));
      return;
    }
    const idempotencyKey = req.header('idempotency-key');
    if (!idempotencyKey || idempotencyKey !== parsed.data.paymentId) {
      next(new ValidationError('A matching idempotency-key is required'));
      return;
    }
    try {
      const result = await gateway.create({
        idempotencyKey,
        amountPaise: parsed.data.amountPaise,
        correlationId: req.correlationId,
        callbackUrl: parsed.data.callbackUrl,
      });
      res.status(201).json(
        ok({
          ...result,
          checkoutUrl: `${publicUrl}/checkout/${encodeURIComponent(result.gatewayTransactionId)}`,
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  app.get('/transactions/:gatewayTransactionId', (req, res, next) => {
    const id = z.string().min(1).safeParse(req.params.gatewayTransactionId);
    if (!id.success) {
      next(new ValidationError('Invalid transaction ID', id.error.flatten()));
      return;
    }
    try {
      const status: GatewayStatus = gateway.query(id.data);
      res.status(200).json(ok({ gatewayTransactionId: id.data, status }));
    } catch (error) {
      next(error);
    }
  });

  app.get('/checkout/:gatewayTransactionId', (req, res, next) => {
    const id = z.string().min(1).safeParse(req.params.gatewayTransactionId);
    if (!id.success) {
      next(new ValidationError('Invalid transaction ID', id.error.flatten()));
      return;
    }
    try {
      const status: GatewayStatus = gateway.query(id.data);
      res.status(200).json(
        ok({
          gatewayTransactionId: id.data,
          status,
          message:
            'This is a local simulator checkout; status is controlled by gateway configuration.',
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  app.get('/callbacks/failures', (_req, res) => {
    const failures = gateway
      .getCallbackFailures()
      .map(({ transactionId, correlationId, error }) => ({
        transactionId,
        correlationId,
        message: error instanceof Error ? error.message : 'Unknown callback failure',
      }));
    res.status(200).json(ok(failures));
  });

  registerErrorHandler(app, logger);
  const port = env.PORT ?? env.PAYMENT_GATEWAY_SIMULATOR_PORT;
  const server = app.listen(port, () => {
    logger.info({ port }, 'payment gateway simulator listening');
  });
  registerGracefulShutdown(server, logger, []);
}

void main().catch((error: unknown) => {
  createLogger('payment-gateway-simulator').error(
    { err: error },
    'Payment gateway simulator failed to start',
  );
  process.exitCode = 1;
});
