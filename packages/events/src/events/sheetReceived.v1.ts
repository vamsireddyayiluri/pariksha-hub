import { z } from 'zod';
import { eventEnvelopeSchema } from '../envelope';

export const sheetReceivedPayloadSchema = z.object({
  sheetId: z.string().uuid(),
  batchId: z.string().uuid(),
  candidateId: z.string().uuid(),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
  objectKey: z.string().min(1).max(512),
  hubId: z.string().min(1).max(80),
  batchKey: z.string().min(1).max(160).nullable().optional(),
  shiftId: z.string().min(1).max(40).nullable().optional(),
  answers: z.record(
    z.string().regex(/^[1-9]\d*$/),
    z.string().trim().min(1).nullable(),
  ).nullable().optional(),
}).strict();

export const sheetReceivedEventSchema = eventEnvelopeSchema.extend({
  type: z.literal('scanning.sheet.received'),
  version: z.literal(1),
  producer: z.string().min(1),
  payload: sheetReceivedPayloadSchema,
});

export type SheetReceivedPayload = z.infer<typeof sheetReceivedPayloadSchema>;
