import {
  createEventEnvelope,
  EXAM_FEE_STATUS_CHANGED_TYPE,
  EXAM_FEE_STATUS_CHANGED_VERSION,
  FEE_WAIVER_APPROVED_TYPE,
  type ExamFeeStatusChangedPayload,
  type FeeWaiverApprovedPayload,
} from '@parikshahub/events';
import { ConflictError, NotFoundError } from '@parikshahub/shared';
import {
  type ExamFeePayment,
  type Prisma,
  type PaymentPrismaClient,
} from '@parikshahub/database/payment';
import type { GatewayStatus } from './gateway';

const EXAM_FEE_TYPE = 'EXAM';
const EXAM_FEE_AMOUNT_PAISE = 50_000;

export interface CallbackReconciliation {
  paymentId: string;
  gatewayTransactionId: string;
  callbackStatus: GatewayStatus;
  authoritativeStatus: GatewayStatus;
  callbackOccurredAt: string;
  correlationId: string;
}

export interface PaymentRepository {
  list?: (input: PaymentListInput) => Promise<{ items: ExamFeePayment[]; total: number }>;
  listByApplicant?: (applicantId: string) => Promise<ExamFeePayment[]>;
  getOrCreateExamFee(applicantId: string, now: Date): Promise<ExamFeePayment>;
  attachGatewayTransaction(
    paymentId: string,
    gatewayTransactionId: string,
    now: Date,
  ): Promise<ExamFeePayment>;
  findById(paymentId: string): Promise<ExamFeePayment>;
  reconcileCallback(input: CallbackReconciliation, now: Date): Promise<ExamFeePayment>;
  applyWaiverApproval(
    eventId: string,
    payload: FeeWaiverApprovedPayload,
    correlationId: string,
    now: Date,
  ): Promise<ExamFeePayment>;
}

export interface PaymentListInput {
  page: number;
  pageSize: number;
  applicantId?: string;
  status?: ExamFeePayment['status'];
  search?: string;
  from?: Date;
  to?: Date;
}

export class PrismaPaymentRepository implements PaymentRepository {
  constructor(private readonly prisma: PaymentPrismaClient) {}

  async list(input: PaymentListInput): Promise<{ items: ExamFeePayment[]; total: number }> {
    const uuidSearch = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      input.search ?? '',
    );
    const where: Prisma.ExamFeePaymentWhereInput = {
      applicantId: input.applicantId,
      status: input.status,
      createdAt: {
        gte: input.from,
        lte: input.to,
      },
      ...(input.search
        ? {
            OR: [
              { gatewayTransactionId: { contains: input.search } },
              ...(uuidSearch
                ? [{ id: input.search }, { applicantId: input.search }]
                : []),
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.examFeePayment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
      }),
      this.prisma.examFeePayment.count({ where }),
    ]);
    return { items, total };
  }

  listByApplicant(applicantId: string): Promise<ExamFeePayment[]> {
    return this.prisma.examFeePayment.findMany({
      where: { applicantId },
      orderBy: { createdAt: 'desc' },
    });
  }

  getOrCreateExamFee(applicantId: string, now: Date): Promise<ExamFeePayment> {
    return this.prisma.examFeePayment.upsert({
      where: { applicantId_feeType: { applicantId, feeType: EXAM_FEE_TYPE } },
      create: {
        applicantId,
        feeType: EXAM_FEE_TYPE,
        amountPaise: EXAM_FEE_AMOUNT_PAISE,
        status: 'PENDING',
        createdAt: now,
        updatedAt: now,
      },
      update: {},
    });
  }

  async attachGatewayTransaction(
    paymentId: string,
    gatewayTransactionId: string,
    now: Date,
  ): Promise<ExamFeePayment> {
    const result = await this.prisma.examFeePayment.updateMany({
      where: {
        id: paymentId,
        OR: [{ gatewayTransactionId: null }, { gatewayTransactionId }],
      },
      data: { gatewayTransactionId, updatedAt: now },
    });
    if (result.count !== 1) {
      throw new ConflictError('Payment is already associated with another gateway transaction');
    }
    const payment = await this.prisma.examFeePayment.findUnique({ where: { id: paymentId } });
    if (!payment) {
      throw new NotFoundError('Payment not found');
    }
    return payment;
  }

  async findById(paymentId: string): Promise<ExamFeePayment> {
    const payment = await this.prisma.examFeePayment.findUnique({ where: { id: paymentId } });
    if (!payment) {
      throw new NotFoundError('Payment not found');
    }
    return payment;
  }

  reconcileCallback(input: CallbackReconciliation, now: Date): Promise<ExamFeePayment> {
    return this.prisma.$transaction(
      async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id"
          FROM "payment"."ExamFeePayment"
          WHERE "id" = ${input.paymentId}::uuid
          FOR UPDATE
        `;
        if (locked.length === 0) {
          throw new NotFoundError('Payment not found for gateway callback');
        }

        const payment = await tx.examFeePayment.findUnique({ where: { id: input.paymentId } });
        if (!payment) {
          throw new NotFoundError('Payment not found for gateway callback');
        }
        if (
          payment.gatewayTransactionId &&
          payment.gatewayTransactionId !== input.gatewayTransactionId
        ) {
          throw new ConflictError('Callback transaction does not match the payment');
        }

        const existingCallback = await tx.gatewayCallback.findUnique({
          where: { gatewayTransactionId: input.gatewayTransactionId },
        });
        if (existingCallback) {
          return payment;
        }

        const callbackPayload = {
          callbackStatus: input.callbackStatus,
          authoritativeStatus: input.authoritativeStatus,
          disagreement: input.callbackStatus !== input.authoritativeStatus,
          correlationId: input.correlationId,
          callbackOccurredAt: input.callbackOccurredAt,
        };

        await tx.gatewayCallback.createMany({
          data: {
            gatewayTransactionId: input.gatewayTransactionId,
            status: input.callbackStatus,
            payload: callbackPayload,
            receivedAt: now,
          },
          skipDuplicates: true,
        });

        const status =
          payment.status === 'WAIVED' || payment.status === 'REFUNDED'
            ? payment.status
            : input.authoritativeStatus;
        const updated = await tx.examFeePayment.update({
          where: { id: payment.id },
          data: {
            gatewayTransactionId: input.gatewayTransactionId,
            status,
            updatedAt: now,
          },
        });

        if (payment.status !== updated.status) {
          await this.appendStatusChangedEvent(tx, {
            paymentId: updated.id,
            applicantId: updated.applicantId,
            previousStatus: payment.status,
            status: updated.status,
            amountPaise: updated.amountPaise,
            settlementMethod: updated.status === 'SUCCEEDED' ? 'GATEWAY' : null,
          }, input.correlationId, now, input.gatewayTransactionId);
        }
        return updated;
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  applyWaiverApproval(
    eventId: string,
    payload: FeeWaiverApprovedPayload,
    correlationId: string,
    now: Date,
  ): Promise<ExamFeePayment> {
    return this.prisma.$transaction(
      async (tx) => {
        const inboxInsert = await tx.inboxMessage.createMany({
          data: { eventId, type: FEE_WAIVER_APPROVED_TYPE, consumedAt: now },
          skipDuplicates: true,
        });
        const where = {
          applicantId_feeType: {
            applicantId: payload.applicantId,
            feeType: EXAM_FEE_TYPE,
          },
        };
        if (inboxInsert.count === 0) {
          const existing = await tx.examFeePayment.findUnique({ where });
          if (!existing) {
            throw new ConflictError('Waiver event was already consumed but its payment is missing');
          }
          return existing;
        }

        const previous = await tx.examFeePayment.findUnique({ where });
        const payment = previous
          ? await tx.examFeePayment.update({
              where: { id: previous.id },
              data: {
                status:
                  previous.status === 'PENDING' || previous.status === 'FAILED'
                    ? 'WAIVED'
                    : previous.status,
                updatedAt: now,
              },
            })
          : await tx.examFeePayment.create({
              data: {
                applicantId: payload.applicantId,
                feeType: EXAM_FEE_TYPE,
                amountPaise: EXAM_FEE_AMOUNT_PAISE,
                status: 'WAIVED',
                createdAt: now,
                updatedAt: now,
              },
            });

        if (!previous || previous.status !== payment.status) {
          await this.appendStatusChangedEvent(
            tx,
            {
              paymentId: payment.id,
              applicantId: payment.applicantId,
              previousStatus: previous?.status ?? null,
              status: payment.status,
              amountPaise: payment.amountPaise,
              settlementMethod: payment.status === 'WAIVED' ? 'WAIVER' : null,
            },
            correlationId,
            now,
            eventId,
          );
        }
        return payment;
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  private async appendStatusChangedEvent(
    tx: Prisma.TransactionClient,
    payload: ExamFeeStatusChangedPayload,
    correlationId: string,
    now: Date,
    causationId: string,
  ): Promise<void> {
    const event = createEventEnvelope({
      type: EXAM_FEE_STATUS_CHANGED_TYPE,
      version: EXAM_FEE_STATUS_CHANGED_VERSION,
      producer: 'payment-service',
      correlationId,
      causationId,
      payload,
      occurredAt: now,
    });

    await tx.outboxMessage.create({
      data: {
        eventId: event.eventId,
        type: event.type,
        version: event.version,
        correlationId: event.correlationId,
        causationId: event.causationId,
        occurredAt: now,
        producer: event.producer,
        payload: event.payload,
        createdAt: now,
        availableAt: now,
      },
    });
  }
}
