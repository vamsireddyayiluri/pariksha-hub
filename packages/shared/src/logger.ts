import pino from 'pino';
import type { Logger } from 'pino';

export type { Logger };

/**
 * Structured JSON logger. One instance per process; use `.child({ correlationId })`
 * per request/job so every line in that unit of work carries the trace ID.
 */
export function createLogger(serviceName: string, level: string = 'info'): Logger {
  return pino({
    name: serviceName,
    level,
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label) => ({ level: label }),
    },
  });
}

export function withCorrelationId(logger: Logger, correlationId: string): Logger {
  return logger.child({ correlationId });
}
