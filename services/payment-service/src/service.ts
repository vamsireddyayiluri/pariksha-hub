import {
  FEE_WAIVER_APPROVED_TYPE,
  FEE_WAIVER_APPROVED_VERSION,
  feeWaiverApprovedPayloadSchema,
  type EventEnvelope,
} from '@parikshahub/events';
import { ConflictError, ForbiddenError, type Clock } from '@parikshahub/shared';
import type { ExamFeePayment } from '@parikshahub/database/payment';
import type { GatewayStatus, PaymentGateway } from './gateway';
import type { PaymentListInput, PaymentRepository } from './repository';

export interface GatewayCallbackInput {
  paymentId: string;
  gatewayTransactionId: string;
  status: GatewayStatus;
  createdAt: string;
}

export interface PaymentView {
  payment: Pick<
    ExamFeePayment,
    'id' | 'applicantId' | 'feeType' | 'amountPaise' | 'status' | 'gatewayTransactionId' | 'createdAt' | 'updatedAt'
  >;
  checkoutUrl: string | null;
}

export class PaymentService {
  constructor(
    private readonly repository: PaymentRepository,
    private readonly gateway: PaymentGateway,
    private readonly clock: Clock,
  ) {}

  async createExamFee(applicantId: string, correlationId: string): Promise<PaymentView> {
    const now = this.clock.now();
    let payment = await this.repository.getOrCreateExamFee(applicantId, now);
    if (payment.status === 'WAIVED' || payment.status === 'SUCCEEDED') {
      return { payment: this.toPaymentView(payment), checkoutUrl: null };
    }

    const session = await this.gateway.createPayment({
      paymentId: payment.id,
      amountPaise: payment.amountPaise,
      correlationId,
    });
    payment = await this.repository.attachGatewayTransaction(
      payment.id,
      session.gatewayTransactionId,
      this.clock.now(),
    );
    return { payment: this.toPaymentView(payment), checkoutUrl: session.checkoutUrl };
  }

  async getPayment(paymentId: string): Promise<PaymentView> {
    return {
      payment: this.toPaymentView(await this.repository.findById(paymentId)),
      checkoutUrl: null,
    };
  }

  async listPayments(input: PaymentListInput): Promise<{ items: PaymentView[]; total: number }> {
    if (!this.repository.list) {
      throw new ConflictError('Payment repository does not support listing');
    }
    const result = await this.repository.list(input);
    return {
      items: result.items.map((payment) => ({
        payment: this.toPaymentView(payment),
        checkoutUrl: null,
      })),
      total: result.total,
    };
  }

  async listOwnPayments(applicantId: string): Promise<PaymentView[]> {
    if (!this.repository.listByApplicant) {
      throw new ConflictError('Payment repository does not support candidate listing');
    }
    const payments = await this.repository.listByApplicant(applicantId);
    return payments.map((payment) => ({
      payment: this.toPaymentView(payment),
      checkoutUrl: null,
    }));
  }

  async getOwnPayment(paymentId: string, applicantId: string): Promise<PaymentView> {
    const payment = await this.repository.findById(paymentId);
    if (payment.applicantId !== applicantId) {
      throw new ForbiddenError('Candidates can only access their own payments');
    }
    return { payment: this.toPaymentView(payment), checkoutUrl: null };
  }

  assertApplicant(applicantId: string, principalUserId: string): void {
    if (applicantId !== principalUserId) {
      throw new ForbiddenError('Candidates can only create payments for themselves');
    }
  }

  async handleGatewayCallback(
    callback: GatewayCallbackInput,
    correlationId: string,
  ): Promise<ExamFeePayment> {
    const queriedStatus = await this.gateway.queryStatus(
      callback.gatewayTransactionId,
      correlationId,
    );
    return this.repository.reconcileCallback(
      {
        paymentId: callback.paymentId,
        gatewayTransactionId: callback.gatewayTransactionId,
        callbackStatus: callback.status,
        authoritativeStatus: queriedStatus,
        callbackOccurredAt: callback.createdAt,
        correlationId,
      },
      this.clock.now(),
    );
  }

  async applyFeeWaiver(event: EventEnvelope): Promise<ExamFeePayment> {
    if (
      event.type !== FEE_WAIVER_APPROVED_TYPE ||
      event.version !== FEE_WAIVER_APPROVED_VERSION ||
      event.producer !== 'candidate-service'
    ) {
      throw new ConflictError('Unsupported fee-waiver event type or version');
    }
    const payload = feeWaiverApprovedPayloadSchema.safeParse(event.payload);
    if (!payload.success) {
      throw new ConflictError('Invalid fee-waiver event payload', payload.error.flatten());
    }
    if (Date.parse(payload.data.approvedAt) > this.clock.now().getTime()) {
      throw new ConflictError('Fee-waiver approval time is in the future');
    }
    return this.repository.applyWaiverApproval(
      event.eventId,
      payload.data,
      event.correlationId,
      this.clock.now(),
    );
  }

  private toPaymentView(
    payment: ExamFeePayment,
  ): PaymentView['payment'] {
    return {
      id: payment.id,
      applicantId: payment.applicantId,
      feeType: payment.feeType,
      amountPaise: payment.amountPaise,
      status: payment.status,
      gatewayTransactionId: payment.gatewayTransactionId,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
    };
  }
}
