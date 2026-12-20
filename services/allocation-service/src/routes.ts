import { Router, type Request } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import {
  ok,
  requireRoles,
  UnauthorizedError,
  ValidationError,
} from '@parikshahub/shared';
import { z } from 'zod';
import type { AllocationService } from './service';

const applicantSchema = z.object({
  id: z.string().uuid(),
  applicationAt: z.string().datetime(),
  districtPreferences: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1)]),
  requiresGroundFloorSeat: z.boolean(),
});

const capacitySchema = z.object({
  centreId: z.string().uuid(),
  districtId: z.string().min(1),
  shiftId: z.string().min(1).max(40),
  capacity: z.number().int().nonnegative(),
  accessibilityCapacity: z.number().int().nonnegative(),
}).refine(
  (value) => value.accessibilityCapacity <= value.capacity,
  { message: 'Accessibility capacity cannot exceed total capacity' },
);

const createRunSchema = z.object({
  runKey: z.string().min(1).max(128),
  applicants: z.array(applicantSchema).min(1),
  capacities: z.array(capacitySchema).min(1),
}).superRefine((value, context) => {
  if (new Set(value.applicants.map((item) => item.id)).size !== value.applicants.length) {
    context.addIssue({ code: 'custom', message: 'Applicant IDs must be unique' });
  }
  for (const applicant of value.applicants) {
    if (new Set(applicant.districtPreferences).size !== 3) {
      context.addIssue({ code: 'custom', message: 'District preferences must be unique' });
    }
  }
  const capacityKeys = value.capacities.map((item) => `${item.centreId}\u0000${item.shiftId}`);
  if (new Set(capacityKeys).size !== capacityKeys.length) {
    context.addIssue({ code: 'custom', message: 'Centre/shift capacities must be unique' });
  }
});

const createRunFromApplicationsSchema = z.object({
  runKey: z.string().min(1).max(128),
  capacities: z.array(capacitySchema).min(1),
}).superRefine((value, context) => {
  const capacityKeys = value.capacities.map((item) => `${item.centreId}\u0000${item.shiftId}`);
  if (new Set(capacityKeys).size !== capacityKeys.length) {
    context.addIssue({ code: 'custom', message: 'Centre/shift capacities must be unique' });
  }
});

const runParamsSchema = z.object({ allocationRunId: z.string().uuid() });
const listRunsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
  status: z.enum(['PENDING', 'RUNNING', 'COMPLETED', 'FAILED']).optional(),
  runKey: z.string().trim().min(1).max(128).optional(),
}).strict();
const assignmentQuerySchema = z.object({
  allocationRunId: z.string().uuid().optional(),
  centreId: z.string().uuid().optional(),
  shiftId: z.string().trim().min(1).max(40).optional(),
}).strict();

function candidateUserId(req: Request): string {
  if (!req.principal) throw new UnauthorizedError('Authentication required');
  return req.principal.userId;
}

export function createAllocationRouter(service: AllocationService): Router {
  const router = Router();

  router.post(
    '/',
    requireRoles('ExamAdmin'),
    async (req: Request<ParamsDictionary, unknown, unknown>, res, next) => {
      const parsed = createRunSchema.safeParse(req.body);
      if (!parsed.success) {
        next(new ValidationError('Invalid allocation request', parsed.error.flatten()));
        return;
      }
      try {
        const run = await service.createRun({
          ...parsed.data,
          applicants: parsed.data.applicants.map((applicant) => ({
            ...applicant,
            applicationAt: new Date(applicant.applicationAt),
          })),
        }, req.correlationId);
        res.status(202).json(ok(run));
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/from-applications',
    requireRoles('ExamAdmin'),
    async (req: Request<ParamsDictionary, unknown, unknown>, res, next) => {
      const parsed = createRunFromApplicationsSchema.safeParse(req.body);
      if (!parsed.success) {
        next(new ValidationError('Invalid application-backed allocation request',
          parsed.error.flatten()));
        return;
      }
      try {
        const actor = req.principal;
        if (!actor) {
          next(new UnauthorizedError('Authentication required'));
          return;
        }
        const run = await service.createRunFromApplications(parsed.data, {
          role: actor.role,
          userId: actor.userId,
          correlationId: req.correlationId,
        });
        res.status(202).json(ok(run));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get('/', requireRoles('ExamAdmin'), async (req, res, next) => {
    const query = listRunsQuerySchema.safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid allocation-run filters', query.error.flatten()));
      return;
    }
    try {
      const result = await service.listRuns(query.data);
      res.status(200).json(ok(result.items, {
        page: query.data.page,
        pageSize: query.data.pageSize,
        total: result.total,
      }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/me', requireRoles('Candidate'), async (req, res, next) => {
    const query = z.object({}).strict().safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid query parameters', query.error.flatten()));
      return;
    }
    try {
      res.status(200).json(ok(await service.getOwnAssignment(candidateUserId(req))));
    } catch (error) {
      next(error);
    }
  });

  router.get('/assignments', requireRoles('ExamAdmin'), async (req, res, next) => {
    const query = assignmentQuerySchema.safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid assignment filters', query.error.flatten()));
      return;
    }
    try {
      res.status(200).json(ok(await service.listAssignments(query.data)));
    } catch (error) {
      next(error);
    }
  });

  router.get(
    '/:allocationRunId',
    requireRoles('ExamAdmin'),
    async (req: Request<{ allocationRunId: string }>, res, next) => {
      const parsed = runParamsSchema.safeParse(req.params);
      if (!parsed.success) {
        next(new ValidationError('Invalid allocation run ID', parsed.error.flatten()));
        return;
      }
      try {
        res.status(200).json(ok(await service.getRun(parsed.data.allocationRunId)));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/:allocationRunId/result',
    requireRoles('ExamAdmin'),
    async (req: Request<{ allocationRunId: string }>, res, next) => {
      const parsed = runParamsSchema.safeParse(req.params);
      if (!parsed.success) {
        next(new ValidationError('Invalid allocation run ID', parsed.error.flatten()));
        return;
      }
      try {
        res.status(200).json(ok(await service.getResult(parsed.data.allocationRunId)));
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
