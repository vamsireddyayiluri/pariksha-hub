import { describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { createServiceApp, registerErrorHandler } from './serviceBase';
import { ConflictError } from './errors';
import { CORRELATION_HEADER } from '@parikshahub/config';

function buildTestApp(readinessChecks: Record<string, () => Promise<boolean>> = {}) {
  const logger = pino({ level: 'silent' });
  const app = createServiceApp({ serviceName: 'test-service', logger, readinessChecks });

  app.get('/boom', () => {
    throw new ConflictError('already exists');
  });
  app.get('/boom-unhandled', () => {
    throw new Error('surprise');
  });
  app.get('/ok', (_req, res) => res.json({ data: 'fine', error: null, meta: {} }));

  registerErrorHandler(app, logger);
  return app;
}

describe('createServiceApp', () => {
  it('GET /health always returns 200', async () => {
    const app = buildTestApp();
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', service: 'test-service' });
  });

  it('GET /ready returns 200 when all checks pass', async () => {
    const app = buildTestApp({ db: async () => true, redis: async () => true });
    const res = await request(app).get('/ready');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ready');
  });

  it('GET /ready returns 503 when any check fails', async () => {
    const app = buildTestApp({ db: async () => true, redis: async () => false });
    const res = await request(app).get('/ready');
    expect(res.status).toBe(503);
    expect(res.body.status).toBe('not-ready');
  });

  it('echoes back an inbound correlation ID header', async () => {
    const app = buildTestApp();
    const res = await request(app).get('/health').set(CORRELATION_HEADER, 'abc-123');
    expect(res.headers[CORRELATION_HEADER]).toBe('abc-123');
  });

  it('generates a correlation ID when none is supplied', async () => {
    const app = buildTestApp();
    const res = await request(app).get('/health');
    expect(res.headers[CORRELATION_HEADER]).toBeTruthy();
  });

  it('maps a thrown AppError to its status code and the envelope shape', async () => {
    const app = buildTestApp();
    const res = await request(app).get('/boom');
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      data: null,
      error: { code: 'CONFLICT', message: 'already exists', details: undefined },
      meta: {},
    });
  });

  it('maps an unhandled Error to a 500 without leaking internals', async () => {
    const app = buildTestApp();
    const res = await request(app).get('/boom-unhandled');
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
  });

  it('returns a 404 envelope for an unknown route', async () => {
    const app = buildTestApp();
    const res = await request(app).get('/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
