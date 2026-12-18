import { describe, expect, it } from 'vitest';
import { ConflictError, NotFoundError, ValidationError, isAppError } from './errors';
import { fail, ok } from './envelope';

describe('typed errors', () => {
  it('carries status code, error code and message', () => {
    const err = new NotFoundError('Application not found');
    expect(err.statusCode).toBe(404);
    expect(err.code).toBe('NOT_FOUND');
    expect(err.message).toBe('Application not found');
    expect(err.name).toBe('NotFoundError');
  });

  it('is identified correctly by isAppError, bare Error is not', () => {
    expect(isAppError(new ConflictError('dup'))).toBe(true);
    expect(isAppError(new Error('plain'))).toBe(false);
  });

  it('carries optional details', () => {
    const err = new ValidationError('bad input', { field: 'email' });
    expect(err.details).toEqual({ field: 'email' });
  });
});

describe('response envelope', () => {
  it('ok() sets data and leaves error null', () => {
    const envelope = ok({ id: 1 });
    expect(envelope.data).toEqual({ id: 1 });
    expect(envelope.error).toBeNull();
  });

  it('fail() sets error and leaves data null', () => {
    const envelope = fail('NOT_FOUND', 'missing');
    expect(envelope.data).toBeNull();
    expect(envelope.error).toEqual({ code: 'NOT_FOUND', message: 'missing', details: undefined });
  });
});
