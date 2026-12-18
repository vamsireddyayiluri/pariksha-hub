import { describe, expect, it } from 'vitest';
import { FixedClock, SystemClock } from './clock';

describe('FixedClock', () => {
  it('returns the same instant until advanced', () => {
    const clock = new FixedClock(new Date('2026-12-19T10:00:00.000Z'));
    expect(clock.now().toISOString()).toBe('2026-12-19T10:00:00.000Z');
    expect(clock.now().toISOString()).toBe('2026-12-19T10:00:00.000Z');
  });

  it('advances by the given number of milliseconds', () => {
    const clock = new FixedClock(new Date('2026-12-19T10:00:00.000Z'));
    clock.advance(60_000);
    expect(clock.now().toISOString()).toBe('2026-12-19T10:01:00.000Z');
  });

  it('can jump to a specific instant', () => {
    const clock = new FixedClock(new Date('2026-12-19T10:00:00.000Z'));
    clock.set(new Date('2027-01-01T00:00:00.000Z'));
    expect(clock.now().toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('returned Date instances are independent copies (mutating one does not affect the clock)', () => {
    const clock = new FixedClock(new Date('2026-12-19T10:00:00.000Z'));
    const first = clock.now();
    first.setFullYear(2000);
    expect(clock.now().toISOString()).toBe('2026-12-19T10:00:00.000Z');
  });
});

describe('SystemClock', () => {
  it('returns a Date close to the real current time', () => {
    const before = Date.now();
    const value = new SystemClock().now().getTime();
    const after = Date.now();
    expect(value).toBeGreaterThanOrEqual(before);
    expect(value).toBeLessThanOrEqual(after);
  });
});
