import type { Logger } from 'pino';

/**
 * SIGTERM/SIGINT handling for workers (no HTTP server to close, but still
 * needs to stop consuming, finish in-flight jobs via the given cleanup
 * functions, then exit).
 */
export function registerWorkerGracefulShutdown(
  logger: Logger,
  cleanupFns: Array<() => Promise<void>>,
): void {
  let shuttingDown = false;

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'worker graceful shutdown started');

    for (const cleanup of cleanupFns) {
      try {
        await cleanup();
      } catch (err) {
        logger.error({ err }, 'error during worker shutdown cleanup');
      }
    }

    logger.info('worker graceful shutdown complete');
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}
