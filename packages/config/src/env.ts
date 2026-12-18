import { z } from 'zod';

/**
 * Env fields every process (service or worker) needs, regardless of its own
 * specific config. Each process composes this with its own schema via
 * `commonEnvSchema.extend({ ... })` and validates through
 * `@parikshahub/shared`'s `loadEnv`.
 */
export const commonEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
});

export type CommonEnv = z.infer<typeof commonEnvSchema>;
