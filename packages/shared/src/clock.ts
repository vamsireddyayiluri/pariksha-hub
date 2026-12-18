/**
 * Injectable clock — never call `Date.now()`/`new Date()` directly in
 * business logic. Production code uses `SystemClock`; tests use `FixedClock`
 * (or advance it) so publication minutes and deadlines are testable without
 * waiting.
 */
export interface Clock {
  now(): Date;
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

export class FixedClock implements Clock {
  private current: Date;

  constructor(initial: Date) {
    this.current = initial;
  }

  now(): Date {
    return new Date(this.current.getTime());
  }

  /** Move the clock forward (or backward) by the given number of milliseconds. */
  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }

  /** Jump directly to a specific instant. */
  set(date: Date): void {
    this.current = new Date(date.getTime());
  }
}
