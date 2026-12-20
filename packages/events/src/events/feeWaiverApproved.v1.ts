import { z } from 'zod';

export const FEE_WAIVER_APPROVED_TYPE = 'candidate.fee-waiver-approved';
export const FEE_WAIVER_APPROVED_VERSION = 1;

export const feeWaiverApprovedPayloadSchema = z.object({
  applicantId: z.string().uuid(),
  approvedBy: z.string().min(1),
  approvedAt: z.string().datetime(),
});

export type FeeWaiverApprovedPayload = z.infer<typeof feeWaiverApprovedPayloadSchema>;
