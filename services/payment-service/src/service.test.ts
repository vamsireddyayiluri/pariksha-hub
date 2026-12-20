import * as fc from 'fast-check';
import { createEventEnvelope } from '@parikshahub/events';
import { AppError, FixedClock } from '@parikshahub/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExamFeePayment } from '@parikshahub/database/payment';
import type { PaymentGateway } from './gateway';
import type { PaymentRepository } from './repository';
import { PaymentService } from './service';

const applicantId = 'c3b9df12-37ac-4b54-a905-04e6d9d4ca20';
const paymentId = '5159508b-25b7-4382-8b10-218f4c559402';
const gatewayTransactionId = 'gateway-5159508b-25b7-4382-8b10-218f4c559402';
const fixedDate = new Date('2026-12-19T00:00:00.000Z');
const propertySeed = Number(process.env.PROPERTY_SEED ?? '20261219');

if (!Number.isSafeInteger(propertySeed) || propertySeed < 0) {
  throw new Error('PROPERTY_SEED must be a non-negative safe integer');
}

function payment(status: ExamFeePayment['status'] = 'PENDING'): ExamFeePayment {
  return {
    id: paymentId,
    applicantId,
    feeType: 'EXAM',
    amountPaise: 50_000,
    status,
    gatewayTransactionId: status === 'PENDING' ? null : gatewayTransactionId,
    createdAt: fixedDate,
    updatedAt: fixedDate,
  };
}

describe('PaymentService', () => {
  let repository: PaymentRepository;
  let gateway: PaymentGateway;
  let service: PaymentService;

  beforeEach(() => {
    repository = {
      getOrCreateExamFee: vi.fn().mockResolvedValue(payment()),
      attachGatewayTransaction: vi.fn().mockResolvedValue(payment()),
      findById: vi.fn().mockResolvedValue(payment()),
      reconcileCallback: vi.fn().mockResolvedValue(payment('SUCCEEDED')),
      applyWaiverApproval: vi.fn().mockResolvedValue(payment('WAIVED')),
    };
    gateway = {
      createPayment: vi.fn().mockResolvedValue({
        gatewayTransactionId,
        checkoutUrl: 'http://localhost:4010/checkout/test',
      }),
      queryStatus: vi.fn().mockResolvedValue('SUCCEEDED'),
    };
    service = new PaymentService(repository, gateway, new FixedClock(fixedDate));
  });

  it(`creates only one gateway transaction for concurrent retries (seed ${propertySeed})`, async () => {
    process.stdout.write(`Payment idempotency property seed: ${propertySeed}\n`);
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 20 }), async (requestCount) => {
        let nextTransactionNumber = 0;
        const transactions = new Map<
          string,
          { gatewayTransactionId: string; checkoutUrl: string }
        >();
        const serviceGateway: PaymentGateway = {
          createPayment: async (request) => {
            let transaction = transactions.get(request.paymentId);
            if (!transaction) {
              nextTransactionNumber += 1;
              transaction = {
                gatewayTransactionId: `gateway-${nextTransactionNumber}`,
                checkoutUrl: `http://localhost:4010/checkout/${nextTransactionNumber}`,
              };
              transactions.set(request.paymentId, transaction);
            }
            return transaction;
          },
          queryStatus: async () => 'SUCCEEDED',
        };
        const service = new PaymentService(repository, serviceGateway, new FixedClock(fixedDate));

        const results = await Promise.all(
          Array.from({ length: requestCount }, () =>
            service.createExamFee(applicantId, 'payment-property-correlation'),
          ),
        );

        expect(nextTransactionNumber).toBe(1);
        expect(transactions.size).toBe(1);
        expect(new Set(results.map((result) => result.payment.id)).size).toBe(1);
      }),
      { seed: propertySeed, numRuns: 30 },
    );
  });

  it('keeps the payment pending when the gateway accepted a charge but its response timed out', async () => {
    vi.mocked(gateway.createPayment).mockRejectedValue(
      new AppError('Create response timed out after acceptance', 504, 'TIMEOUT'),
    );

    await expect(service.createExamFee(applicantId, 'correlation-timeout')).rejects.toMatchObject({
      code: 'TIMEOUT',
    });

    expect(repository.attachGatewayTransaction).not.toHaveBeenCalled();
    expect(repository.reconcileCallback).not.toHaveBeenCalled();
  });

  it('uses the status-query result when a callback disagrees', async () => {
    vi.mocked(gateway.queryStatus).mockResolvedValue('FAILED');

    await service.handleGatewayCallback(
      {
        paymentId,
        gatewayTransactionId,
        status: 'SUCCEEDED',
        createdAt: fixedDate.toISOString(),
      },
      'correlation-2',
    );

    expect(repository.reconcileCallback).toHaveBeenCalledWith(
      expect.objectContaining({
        callbackStatus: 'SUCCEEDED',
        authoritativeStatus: 'FAILED',
        correlationId: 'correlation-2',
      }),
      fixedDate,
    );
  });

  it('passes an approved waiver event through to the inbox-backed repository', async () => {
    const event = createEventEnvelope({
      type: 'candidate.fee-waiver-approved',
      version: 1,
      producer: 'candidate-service',
      correlationId: 'correlation-3',
      occurredAt: fixedDate,
      payload: {
        applicantId,
        approvedBy: 'board-admin',
        approvedAt: fixedDate.toISOString(),
      },
    });

    const result = await service.applyFeeWaiver(event);

    expect(repository.applyWaiverApproval).toHaveBeenCalledWith(
      event.eventId,
      event.payload,
      event.correlationId,
      fixedDate,
    );
    expect(result.status).toBe('WAIVED');
  });
});
