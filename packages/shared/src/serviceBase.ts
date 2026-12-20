import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import type { Logger } from 'pino';
import { correlationIdMiddleware } from './correlation';
import { isAppError } from './errors';
import { fail } from './envelope';

export type ReadinessCheck = () => Promise<boolean>;

export interface ServiceBaseOptions {
  serviceName: string;
  logger: Logger;
  /** Checks run for GET /ready; all must pass for the service to report ready. */
  readinessChecks?: Record<string, ReadinessCheck>;
}

/**
 * Base Express app every service starts from: correlation ID middleware,
 * JSON body parsing, /health (liveness) and /ready (readiness), and a
 * catch-all 404. The central error-handling middleware must be registered
 * by the caller via `registerErrorHandler` *after* all routes are mounted.
 */
export function createServiceApp(options: ServiceBaseOptions): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '20mb' }));
  app.use((_req, res, next) => {
    res.header('access-control-allow-origin', '*');
    res.header(
      'access-control-allow-headers',
      'content-type,x-correlation-id,x-demo-role,x-demo-user-id',
    );
    res.header('access-control-allow-methods', 'GET,POST,PUT,PATCH,OPTIONS');
    if (_req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(correlationIdMiddleware());

  app.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({ status: 'ok', service: options.serviceName });
  });

  app.get('/ready', async (_req: Request, res: Response) => {
    const checks = options.readinessChecks ?? {};
    const entries = Object.entries(checks);
    const results = await Promise.all(
      entries.map(async ([name, check]) => {
        try {
          return [name, await check()] as const;
        } catch (error: unknown) {
          options.logger.error(
            { err: error, check: name },
            'service readiness check failed',
          );
          return [name, false] as const;
        }
      }),
    );
    const allOk = results.every(([, ok]) => ok);
    res.status(allOk ? 200 : 503).json({
      status: allOk ? 'ready' : 'not-ready',
      checks: Object.fromEntries(results),
    });
  });

  return app;
}

/** Mount last, after every route — maps thrown errors to the response envelope. */
export function registerErrorHandler(app: Express, logger: Logger): void {
  app.use((req: Request, res: Response) => {
    res.status(404).json(fail('NOT_FOUND', `No route for ${req.method} ${req.path}`));
  });

  // Express recognises an error middleware by its 4-argument arity; keep all 4 params.
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const log = logger.child({ correlationId: req.correlationId });
    if (isAppError(err)) {
      log.warn({ err }, 'request failed with a handled error');
      res.status(err.statusCode).json(fail(err.code, err.message, err.details));
      return;
    }
    log.error({ err }, 'request failed with an unhandled error');
    res.status(500).json(fail('INTERNAL_ERROR', 'An unexpected error occurred'));
  });
}

/**
 * Registers SIGTERM/SIGINT handlers that stop accepting new connections,
 * run the given cleanup functions (closing DB/broker/etc clients), then exit.
 */
export function registerGracefulShutdown(
  server: Server,
  logger: Logger,
  cleanupFns: Array<() => Promise<void>>,
): void {
  let shuttingDown = false;

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'graceful shutdown started');

    server.close(() => {
      logger.info('http server closed');
    });

    for (const cleanup of cleanupFns) {
      try {
        await cleanup();
      } catch (err) {
        logger.error({ err }, 'error during shutdown cleanup');
      }
    }

    logger.info('graceful shutdown complete');
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}
