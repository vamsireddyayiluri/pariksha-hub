import { FixedClock } from '@parikshahub/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  PaymentGatewaySimulator,
  type GatewayFaults,
  type GatewayScheduler,
} from './gateway';

const defaultFaults: GatewayFaults = {
  createResponseDelayMs: 0,
  createTimeoutMs: 5000,
  callbackDelayMs: 0,
  duplicateCallback: false,
  duplicateCallbackDelayMs: 3_600_000,
  callbackStatus: 'SUCCEEDED',
  queryStatus: 'SUCCEEDED',
};

describe('PaymentGatewaySimulator', () => {
  it('returns the original transaction and schedules only one charge for a repeated key', async () => {
    const deliverCallback = vi.fn().mockResolvedValue(undefined);
    const scheduler: GatewayScheduler = { sleep: async () => undefined };
    const simulator = new PaymentGatewaySimulator(
      defaultFaults,
      new FixedClock(new Date('2026-12-19T00:00:00.000Z')),
      scheduler,
      () => 'gateway-txn-1',
      deliverCallback,
    );
    const request = {
      idempotencyKey: '5159508b-25b7-4382-8b10-218f4c559402',
      amountPaise: 50_000,
      correlationId: 'correlation-1',
      callbackUrl: 'http://localhost:4002/payments/gateway/callback',
    };

    const first = await simulator.create(request);
    const second = await simulator.create(request);

    expect(second.gatewayTransactionId).toBe(first.gatewayTransactionId);
    expect(deliverCallback).toHaveBeenCalledTimes(1);
  });

  it('accepts a charge even when the create response times out', async () => {
    const simulator = new PaymentGatewaySimulator(
      { ...defaultFaults, createResponseDelayMs: 100, createTimeoutMs: 10 },
      new FixedClock(new Date('2026-12-19T00:00:00.000Z')),
      { sleep: async () => undefined },
      () => 'gateway-txn-timeout',
      async () => undefined,
    );

    await expect(
      simulator.create({
        idempotencyKey: '5159508b-25b7-4382-8b10-218f4c559402',
        amountPaise: 50_000,
        correlationId: 'correlation-2',
        callbackUrl: 'http://localhost:4002/payments/gateway/callback',
      }),
    ).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(simulator.query('gateway-txn-timeout')).toBe('SUCCEEDED');
  });

  it('can schedule a delayed duplicate callback while status query disagrees', async () => {
    const delays: number[] = [];
    const deliverCallback = vi.fn().mockResolvedValue(undefined);
    const simulator = new PaymentGatewaySimulator(
      {
        ...defaultFaults,
        callbackDelayMs: 100,
        duplicateCallback: true,
        duplicateCallbackDelayMs: 3_600_000,
        callbackStatus: 'SUCCEEDED',
        queryStatus: 'FAILED',
      },
      new FixedClock(new Date('2026-12-19T00:00:00.000Z')),
      { sleep: async (ms) => void delays.push(ms) },
      () => 'gateway-txn-late-duplicate',
      deliverCallback,
    );

    await simulator.create({
      idempotencyKey: '5159508b-25b7-4382-8b10-218f4c559402',
      amountPaise: 50_000,
      correlationId: 'correlation-3',
      callbackUrl: 'http://localhost:4002/payments/gateway/callback',
    });
    await new Promise<void>((resolve) => setImmediate(resolve));

    expect(delays).toContain(3_600_100);
    expect(deliverCallback).toHaveBeenCalledTimes(2);
    expect(simulator.query('gateway-txn-late-duplicate')).toBe('FAILED');
  });
});
