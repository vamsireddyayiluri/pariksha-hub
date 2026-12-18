import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { EnvValidationError, loadEnv } from './env';

describe('loadEnv', () => {
  const schema = z.object({
    PORT: z.coerce.number().int().positive(),
    NAME: z.string().min(1),
  });

  it('parses and coerces a valid env source', () => {
    const env = loadEnv('test-service', schema, { PORT: '4001', NAME: 'candidate' });
    expect(env).toEqual({ PORT: 4001, NAME: 'candidate' });
  });

  it('throws EnvValidationError listing every problem, not just the first', () => {
    try {
      loadEnv('test-service', schema, { PORT: 'not-a-number' });
      expect.unreachable('loadEnv should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(EnvValidationError);
      const message = (err as Error).message;
      expect(message).toContain('test-service');
      expect(message).toContain('PORT');
      expect(message).toContain('NAME');
    }
  });
});
