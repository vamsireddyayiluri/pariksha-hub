import { z } from 'zod';

export const admitCardDocumentSchema = z.object({
  candidateName: z.string().trim().min(1).max(160),
  rollNumber: z.string().trim().min(1).max(64),
  examName: z.string().trim().min(1).max(200),
  examDate: z.iso.date(),
  centreName: z.string().trim().min(1).max(200),
  centreAddress: z.string().trim().min(1).max(500),
  shiftLabel: z.string().trim().min(1).max(100),
});

export const createAdmitCardJobSchema = z.object({
  candidateId: z.uuid(),
  version: z.number().int().positive(),
  queueIntent: z.enum(['URGENT', 'BULK']),
  document: admitCardDocumentSchema,
});

export const admitCardJobIdParamsSchema = z.object({
  jobId: z.uuid(),
});

export const admitCardVerificationParamsSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/),
});
