import type { ZodSchema } from 'zod';

export class EnvValidationError extends Error {
  constructor(serviceName: string, issues: string) {
    super(`Invalid environment for "${serviceName}":\n${issues}`);
    this.name = 'EnvValidationError';
  }
}

/**
 * Fail-fast env loader. Throws `EnvValidationError` with every problem
 * listed if validation fails — the entry point catches it, logs it, and
 * exits, rather than letting bad config surface deep in business logic.
 */
export function loadEnv<T>(
  serviceName: string,
  schema: ZodSchema<T>,
  source: NodeJS.ProcessEnv = process.env,
): T {
  const result = schema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new EnvValidationError(serviceName, issues);
  }
  return result.data;
}
