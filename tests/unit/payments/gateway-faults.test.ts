import { FixedClock } from '@parikshahub/shared';
import { describe, expect, test, vi } from 'vitest';
import {
  PaymentGatewaySimulator,
  type GatewayCallback,
} from '../../../simulators/payment-gateway/src/gateway';

const clock = new FixedClock(new Date('2026-12-20T00:00:00.000Z'));
const seed = 4004;

describe('payment gateway timeout and callback faults', () => {
  test(`accepts once, times out, delivers duplicate callback one simulated hour later (seed ${seed})`, async () => {
    process.stdout.write(`Payment fault simulation seed: ${seed}\n`);
    const callbacks: GatewayCallback[] = [];
    const scheduler = new ControlledScheduler(clock);
    const nextId = vi.fn(() => 'gateway-4004');
    const simulator = new PaymentGatewaySimulator(
      {
        createResponseDelayMs: 100,
        createTimeoutMs: 10,
        callbackDelayMs: 3_000,
        duplicateCallback: true,
        duplicateCallbackDelayMs: 3_600_000,
        callbackStatus: 'SUCCEEDED',
        queryStatus: 'SUCCEEDED',
      },
      clock,
      scheduler,
      nextId,
      async (callback) => {
        callbacks.push(callback);
      },
    );
    const input = {
      idempotencyKey: 'payment-4004',
      amountPaise: 50_000,
      correlationId: 'correlation-4004',
      callbackUrl: 'http://localhost/callback',
    };

    await expect(simulator.create(input)).rejects.toMatchObject({ code: 'TIMEOUT' });
    await expect(simulator.create(input)).rejects.toMatchObject({ code: 'TIMEOUT' });
    await scheduler.advanceTo(3_000);
    await scheduler.advanceTo(3_603_000);

    expect(nextId).toHaveBeenCalledTimes(1);
    expect(simulator.query('gateway-4004')).toBe('SUCCEEDED');
    expect(callbacks).toHaveLength(2);
    expect(callbacks[1]?.createdAt).not.toBe(callbacks[0]?.createdAt);
    expect(Date.parse(callbacks[1]?.createdAt ?? '') -
      Date.parse(callbacks[0]?.createdAt ?? '')).toBe(3_600_000);
  });
});

class ControlledScheduler {
  private readonly pending: Array<{ at: number; resolve: () => void }> = [];
  private elapsed = 0;

  constructor(private readonly fixedClock: FixedClock) {}

  sleep(milliseconds: number): Promise<void> {
    if (milliseconds <= 10) return Promise.resolve();
    return new Promise((resolve) => {
      this.pending.push({ at: this.elapsed + milliseconds, resolve });
    });
  }

  async advanceTo(milliseconds: number): Promise<void> {
    this.fixedClock.advance(milliseconds - this.elapsed);
    this.elapsed = milliseconds;
    const ready = this.pending.filter((item) => item.at <= milliseconds);
    for (const item of ready) {
      item.resolve();
    }
    this.pending.splice(0, this.pending.length,
      ...this.pending.filter((item) => item.at > milliseconds));
    await Promise.resolve();
    await Promise.resolve();
  }
}
