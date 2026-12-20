import { AppError, type Clock } from '@parikshahub/shared';

export type GatewayStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED';

export interface GatewayFaults {
  /** Delay before the create response is delivered to the caller. */
  createResponseDelayMs: number;
  /** Client-side create deadline; a timeout does not cancel the charge. */
  createTimeoutMs: number;
  callbackDelayMs: number;
  duplicateCallback: boolean;
  /** Delay after the first callback, not after creation. */
  duplicateCallbackDelayMs: number;
  callbackStatus: GatewayStatus;
  queryStatus: GatewayStatus;
}

export interface GatewayCallback {
  paymentId: string;
  gatewayTransactionId: string;
  status: GatewayStatus;
  correlationId: string;
  createdAt: string;
}

export interface GatewayScheduler {
  /** Resolve after the specified simulated or real duration. */
  sleep(ms: number): Promise<void>;
}

export class GatewaySimulatorError extends AppError {
  constructor(
    code: 'INVALID_CONFIG' | 'CONFLICT' | 'NOT_FOUND' | 'TIMEOUT',
    message: string,
  ) {
    const statusCode =
      code === 'INVALID_CONFIG' ? 400 : code === 'CONFLICT' ? 409 : code === 'NOT_FOUND' ? 404 : 504;
    super(message, statusCode, code);
    this.name = 'GatewaySimulatorError';
  }
}

interface Transaction {
  id: string;
  paymentId: string;
  amountPaise: number;
  correlationId: string;
  callbackUrl: string;
  createdAt: string;
}

/**
 * In-process, deliberately non-durable gateway. A create is accepted before
 * its response can time out. Repeating an idempotency key returns the same
 * transaction and does not schedule another charge or callback.
 */
export class PaymentGatewaySimulator {
  private readonly byKey = new Map<string, Transaction>();
  private readonly byId = new Map<string, Transaction>();
  private readonly callbackFailures: Array<{
    transactionId: string;
    correlationId: string;
    error: unknown;
  }> = [];
  private readonly faults: GatewayFaults;

  constructor(
    faults: GatewayFaults,
    private readonly clock: Clock,
    private readonly scheduler: GatewayScheduler,
    private readonly nextTransactionId: () => string,
    private readonly deliverCallback: (
      callback: GatewayCallback,
      callbackUrl: string,
    ) => Promise<void>,
  ) {
    const delays = [
      faults.createResponseDelayMs,
      faults.createTimeoutMs,
      faults.callbackDelayMs,
      faults.duplicateCallbackDelayMs,
    ];
    const statuses: GatewayStatus[] = ['PENDING', 'SUCCEEDED', 'FAILED'];
    if (
      delays.some((delay) => !Number.isSafeInteger(delay) || delay < 0) ||
      !statuses.includes(faults.callbackStatus) ||
      !statuses.includes(faults.queryStatus)
    ) {
      throw new GatewaySimulatorError('INVALID_CONFIG', 'Invalid gateway fault configuration');
    }
    this.faults = { ...faults };
  }

  async create(input: {
    idempotencyKey: string;
    amountPaise: number;
    correlationId: string;
    callbackUrl: string;
  }): Promise<{ gatewayTransactionId: string }> {
    if (
      !input.idempotencyKey ||
      !input.correlationId ||
      !input.callbackUrl ||
      !Number.isSafeInteger(input.amountPaise) ||
      input.amountPaise <= 0
    ) {
      throw new GatewaySimulatorError('INVALID_CONFIG', 'Invalid create request');
    }
    let transaction = this.byKey.get(input.idempotencyKey);
    if (transaction && transaction.amountPaise !== input.amountPaise) {
      throw new GatewaySimulatorError('CONFLICT', 'Idempotency key reused with a different amount');
    }
    if (!transaction) {
      const id = this.nextTransactionId();
      if (!id || this.byId.has(id)) {
        throw new GatewaySimulatorError('CONFLICT', 'Transaction ID must be unique');
      }
      transaction = {
        id,
        paymentId: input.idempotencyKey,
        amountPaise: input.amountPaise,
        correlationId: input.correlationId,
        callbackUrl: input.callbackUrl,
        createdAt: this.clock.now().toISOString(),
      };
      this.byKey.set(input.idempotencyKey, transaction);
      this.byId.set(id, transaction);
      this.scheduleCallback(transaction, this.faults.callbackDelayMs);
      if (this.faults.duplicateCallback) {
        this.scheduleCallback(
          transaction,
          this.faults.callbackDelayMs + this.faults.duplicateCallbackDelayMs,
        );
      }
    }

    const result = { gatewayTransactionId: transaction.id };
    if (this.faults.createResponseDelayMs >= this.faults.createTimeoutMs) {
      await this.scheduler.sleep(this.faults.createTimeoutMs);
      throw new GatewaySimulatorError('TIMEOUT', 'Create response timed out after acceptance');
    }
    await this.scheduler.sleep(this.faults.createResponseDelayMs);
    return result;
  }

  query(gatewayTransactionId: string): GatewayStatus {
    if (!this.byId.has(gatewayTransactionId)) {
      throw new GatewaySimulatorError('NOT_FOUND', 'Unknown gateway transaction');
    }
    return this.faults.queryStatus;
  }

  /** A test/driver must inspect delivery failures; callbacks are not retried. */
  getCallbackFailures(): ReadonlyArray<{
    transactionId: string;
    correlationId: string;
    error: unknown;
  }> {
    return this.callbackFailures.slice();
  }

  private scheduleCallback(transaction: Transaction, delayMs: number): void {
    const callback: GatewayCallback = {
      paymentId: transaction.paymentId,
      gatewayTransactionId: transaction.id,
      status: this.faults.callbackStatus,
      correlationId: transaction.correlationId,
      createdAt: transaction.createdAt,
    };
    void this.scheduler
      .sleep(delayMs)
      .then(() =>
        this.deliverCallback(
          { ...callback, createdAt: this.clock.now().toISOString() },
          transaction.callbackUrl,
        ),
      )
      .catch((error: unknown) => {
        this.callbackFailures.push({
          transactionId: transaction.id,
          correlationId: transaction.correlationId,
          error,
        });
      });
  }
}
