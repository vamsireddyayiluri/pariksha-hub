import { z } from 'zod';

const districtPreferencesSchema = z
  .tuple([
    z.string().trim().min(1).max(120),
    z.string().trim().min(1).max(120),
    z.string().trim().min(1).max(120),
  ])
  .refine((values) => new Set(values).size === 3, 'District preferences must be unique');

const applicationFields = {
  fullName: z.string().trim().min(2).max(160),
  examCode: z.string().trim().min(1).max(80),
  category: z.string().trim().min(1).max(40),
  dateOfBirth: z.coerce.date(),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().min(7).max(32),
  address: z.string().trim().min(5).max(2000),
  homeDistrict: z.string().trim().min(1).max(120),
  districtPreferences: districtPreferencesSchema,
  hasAccessibilityNeeds: z.boolean(),
  requiresGroundFloorSeat: z.boolean(),
  requiresScribe: z.boolean(),
};

export const createApplicationSchema = z.object(applicationFields).strict();
export const updateApplicationSchema = z
  .object(applicationFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');

export const applicantParamsSchema = z.object({ applicantId: z.string().uuid() });
export const emptyQuerySchema = z.object({}).strict();
export const emptyBodySchema = z.object({}).strict();

export const listApplicantsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
  applicationStatus: z.enum(['DRAFT', 'SUBMITTED']).optional(),
  waiverStatus: z.enum(['NOT_REQUESTED', 'PENDING', 'APPROVED', 'REJECTED']).optional(),
  district: z.string().trim().min(1).max(120).optional(),
});

export const allocationPopulationQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(500).default(500),
}).strict();

export const waiverRequestSchema = z
  .object({
    reason: z.string().trim().min(10).max(2000),
  })
  .strict();

export const approveWaiverSchema = z
  .object({
    note: z.string().trim().max(2000).optional(),
  })
  .strict();

export const rejectWaiverSchema = z
  .object({
    reason: z.string().trim().min(5).max(2000),
  })
  .strict();
