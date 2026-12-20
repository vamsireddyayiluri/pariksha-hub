import express from 'express';
import type { AddressInfo } from 'node:net';
import {
  createLogger,
  demoAuthMiddleware,
  registerErrorHandler,
  requireRoles,
} from '@parikshahub/shared';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const roles = ['Candidate', 'ExamAdmin', 'ScanOperator', 'EvalAdmin'] as const;

describe('role authorization denial matrix', () => {
  const app = express();
  app.use(demoAuthMiddleware({ enabled: true }));
  for (const role of roles) {
    app.get(`/protected/${role}`, requireRoles(role), (_req, res) => {
      res.status(200).json({ role });
    });
  }
  registerErrorHandler(app, createLogger('role-test', 'silent'));
  let baseUrl = '';
  let close: () => Promise<void>;

  beforeAll(async () => {
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    close = () => new Promise<void>((resolve, reject) => {
      server.close((error: Error | undefined) => error ? reject(error) : resolve());
    });
  });
  afterAll(async () => close());

  test.each(roles)('%s is denied to every other principal and allowed to itself', async (required) => {
    for (const role of roles) {
      const userId = role === 'Candidate'
        ? '11111111-1111-4111-8111-111111111111'
        : `${role}-user`;
      const response = await fetch(`${baseUrl}/protected/${required}`, {
        headers: { 'x-demo-role': role, 'x-demo-user-id': userId },
      });
      expect(response.status, `${role} -> ${required}`).toBe(role === required ? 200 : 403);
    }
    const anonymous = await fetch(`${baseUrl}/protected/${required}`);
    expect(anonymous.status).toBe(401);
  });
});
