import { Router, type Request } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import {
  ok,
  requireRoles,
  UnauthorizedError,
  ValidationError,
  type DemoPrincipal,
} from '@parikshahub/shared';
import type { AdmitCardService } from './service';
import { admitCardJobIdParamsSchema, createAdmitCardJobSchema } from './validation';
import { admitCardVerificationParamsSchema } from './validation';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';

const jobListQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
  candidateId: z.string().uuid().optional(),
  status: z.enum(['QUEUED', 'GENERATING', 'READY', 'FAILED']).optional(),
}).strict();

const cardListQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
  candidateId: z.string().uuid().optional(),
  status: z.enum(['QUEUED', 'GENERATING', 'READY', 'FAILED', 'REPLACED', 'WITHDRAWN']).optional(),
}).strict();

const cardParamsSchema = z.object({ cardId: z.string().uuid() }).strict();

function principal(req: Request): DemoPrincipal {
  if (!req.principal) throw new UnauthorizedError('Authentication required');
  return req.principal;
}

export function createAdmitCardRouter(service: AdmitCardService): Router {
  const router = Router();

  router.post(
    '/jobs',
    requireRoles('ExamAdmin'),
    async (req: Request<ParamsDictionary, unknown, unknown>, res, next) => {
      const input = createAdmitCardJobSchema.safeParse(req.body);
      if (!input.success) {
        next(new ValidationError('Invalid admit-card job request', input.error.flatten()));
        return;
      }
      try {
        const result = await service.enqueue(input.data, req.correlationId);
        res.status(202).json(ok(result));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get('/jobs', requireRoles('ExamAdmin'), async (req, res, next) => {
    const query = jobListQuerySchema.safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid admit-card job filters', query.error.flatten()));
      return;
    }
    try {
      const result = await service.listJobs(query.data);
      res.status(200).json(ok(result.items, {
        page: query.data.page,
        pageSize: query.data.pageSize,
        total: result.total,
      }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/cards', requireRoles('ExamAdmin'), async (req, res, next) => {
    const query = cardListQuerySchema.safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid admit-card filters', query.error.flatten()));
      return;
    }
    try {
      const result = await service.listCards(query.data);
      res.status(200).json(ok(result.items, {
        page: query.data.page,
        pageSize: query.data.pageSize,
        total: result.total,
      }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/me/jobs', requireRoles('Candidate'), async (req, res, next) => {
    const query = jobListQuerySchema.omit({ candidateId: true }).safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid admit-card job filters', query.error.flatten()));
      return;
    }
    try {
      const result = await service.listJobs({ ...query.data, candidateId: principal(req).userId });
      res.status(200).json(ok(result.items, {
        page: query.data.page,
        pageSize: query.data.pageSize,
        total: result.total,
      }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/me/cards', requireRoles('Candidate'), async (req, res, next) => {
    const query = cardListQuerySchema.omit({ candidateId: true }).safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid admit-card filters', query.error.flatten()));
      return;
    }
    try {
      const result = await service.listCards({ ...query.data, candidateId: principal(req).userId });
      res.status(200).json(ok(result.items, {
        page: query.data.page,
        pageSize: query.data.pageSize,
        total: result.total,
      }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/me/status', requireRoles('Candidate'), async (req, res, next) => {
    try {
      res.status(200).json(ok(await service.ownStatus(principal(req).userId)));
    } catch (error) {
      next(error);
    }
  });

  router.get('/jobs/:jobId', requireRoles('Candidate', 'ExamAdmin'), async (req: Request<{ jobId: string }>, res, next) => {
    const params = admitCardJobIdParamsSchema.safeParse(req.params);
    if (!params.success) {
      next(new ValidationError('Invalid admit-card job ID', params.error.flatten()));
      return;
    }
    try {
      const actor = principal(req);
      const job = actor.role === 'Candidate'
        ? await service.getJobFor(params.data.jobId, actor.userId)
        : await service.getJob(params.data.jobId);
      res.status(200).json(ok(job));
    } catch (error) {
      next(error);
    }
  });

  router.get(
    '/cards/:cardId/download',
    requireRoles('Candidate', 'ExamAdmin'),
    async (req: Request<{ cardId: string }>, res, next) => {
      const params = cardParamsSchema.safeParse(req.params);
      if (!params.success) {
        next(new ValidationError('Invalid admit-card ID', params.error.flatten()));
        return;
      }
      try {
        const actor = principal(req);
        const download = await service.download(params.data.cardId, actor);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${download.fileName}"`);
        await pipeline(download.stream, res);
      } catch (error) {
        next(error);
      }
    },
  );

  router.get('/verify/:token', async (req: Request<{ token: string }>, res, next) => {
    const params = admitCardVerificationParamsSchema.safeParse(req.params);
    if (!params.success) {
      next(new ValidationError('Invalid admit-card verification token', params.error.flatten()));
      return;
    }
    try {
      res.status(200).json(ok(await service.verify(params.data.token)));
    } catch (error) {
      next(error);
    }
  });

  return router;
}
