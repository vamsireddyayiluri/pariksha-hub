import { z } from 'zod';

export const EXAM_FEE_STATUS_CHANGED_TYPE = 'payment.exam-fee-status-changed';
export const EXAM_FEE_STATUS_CHANGED_VERSION = 1;

export const examFeePaymentStatusSchema = z.enum([
  'PENDING',
  'SUCCEEDED',
  'FAILED',
  'WAIVED',
  'REFUNDED',
]);

export const examFeeStatusChangedPayloadSchema = z.object({
  paymentId: z.string().uuid(),
  applicantId: z.string().uuid(),
  previousStatus: examFeePaymentStatusSchema.nullable(),
  status: examFeePaymentStatusSchema,
  amountPaise: z.number().int().nonnegative(),
  settlementMethod: z.enum(['GATEWAY', 'WAIVER']).nullable(),
});

export type ExamFeeStatusChangedPayload = z.infer<typeof examFeeStatusChangedPayloadSchema>;
