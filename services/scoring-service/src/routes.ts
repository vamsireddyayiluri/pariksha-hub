import { Router, type Request } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import {
  ok,
  requireRoles,
  UnauthorizedError,
  ValidationError,
  type DemoPrincipal,
} from '@parikshahub/shared';
import { z } from 'zod';
import type { ScoringService } from './service';

const revisedKeySchema = z.object({
  shiftId: z.string().trim().min(1).max(40),
  questions: z.array(z.object({
    questionNumber: z.number().int().positive(),
    status: z.enum(['ACTIVE', 'DROPPED']),
    correctOptions: z.array(z.string().trim().min(1)).default([]),
  })).min(1),
  reason: z.string().trim().min(1).max(4000),
}).superRefine((input, context) => {
  const seen = new Set<number>();
  for (const [index, question] of input.questions.entries()) {
    if (seen.has(question.questionNumber)) {
      context.addIssue({
        code: 'custom',
        path: ['questions', index, 'questionNumber'],
        message: 'Question numbers must be unique',
      });
    }
    if (question.status === 'ACTIVE' && question.correctOptions.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['questions', index, 'correctOptions'],
        message: 'Active questions require at least one correct option',
      });
    }
    if (new Set(question.correctOptions).size !== question.correctOptions.length) {
      context.addIssue({
        code: 'custom',
        path: ['questions', index, 'correctOptions'],
        message: 'Correct options must be unique',
      });
    }
    seen.add(question.questionNumber);
  }
});

const jobParamsSchema = z.object({ jobId: z.string().uuid() });
const sheetParamsSchema = z.object({ sheetId: z.string().uuid() });
const candidateAssociationSchema = z.object({
  candidateId: z.string().uuid(),
}).strict();
const emptyQuerySchema = z.object({}).strict();
const jobListQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
  shiftId: z.string().trim().min(1).max(40).optional(),
  status: z.enum(['PENDING', 'RUNNING', 'NORMALIZING', 'SUCCEEDED', 'FAILED']).optional(),
}).strict();
const scoreListQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
  sheetId: z.string().uuid().optional(),
  shiftId: z.string().trim().min(1).max(40).optional(),
  answerKeyVersion: z.coerce.number().int().positive().optional(),
  normalizationVersion: z.coerce.number().int().positive().optional(),
}).strict();

function principal(req: Request): DemoPrincipal {
  if (!req.principal) throw new UnauthorizedError('Authentication required');
  return req.principal;
}

export function createScoringRouter(service: ScoringService): Router {
  const router = Router();

  router.get('/final-keys', requireRoles('Candidate', 'EvalAdmin', 'ExamAdmin'), async (_req, res, next) => {
    try {
      res.status(200).json(ok(await service.listFinalKeys()));
    } catch (error) {
      next(error);
    }
  });

  router.post(
    '/revised-keys',
    requireRoles('EvalAdmin'),
    async (req: Request<ParamsDictionary, unknown, unknown>, res, next) => {
      const input = revisedKeySchema.safeParse(req.body);
      if (!input.success) {
        next(new ValidationError('Invalid revised-key request', input.error.flatten()));
        return;
      }
      try {
        const created = await service.publishRevisedKey(input.data, req.correlationId);
        res.status(202).json(ok({
          job: created.job,
          answerKey: {
            id: created.answerKey.id,
            shiftId: created.answerKey.shiftId,
            version: created.answerKey.version,
            status: created.answerKey.status,
            questionCount: created.answerKey.questionCount,
            publishedAt: created.answerKey.publishedAt,
          },
        }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get('/rescore-jobs', requireRoles('EvalAdmin', 'ExamAdmin'), async (req, res, next) => {
    const query = jobListQuerySchema.safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid rescore-job filters', query.error.flatten()));
      return;
    }
    try {
      const result = await service.listRescoreJobs(query.data);
      res.status(200).json(ok(result.items, {
        page: query.data.page,
        pageSize: query.data.pageSize,
        total: result.total,
      }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/rescore-jobs/:jobId', requireRoles('EvalAdmin', 'ExamAdmin'), async (req: Request<{ jobId: string }>, res, next) => {
    const params = jobParamsSchema.safeParse(req.params);
    if (!params.success) {
      next(new ValidationError('Invalid rescore job ID', params.error.flatten()));
      return;
    }
    try {
      res.status(200).json(ok(await service.getRescoreJob(params.data.jobId)));
    } catch (error) {
      next(error);
    }
  });

  router.get('/scores', requireRoles('EvalAdmin', 'ExamAdmin'), async (req, res, next) => {
    const query = scoreListQuerySchema.safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid score filters', query.error.flatten()));
      return;
    }
    try {
      const result = await service.listScores(query.data);
      res.status(200).json(ok(result.items, {
        page: query.data.page,
        pageSize: query.data.pageSize,
        total: result.total,
      }));
    } catch (error) {
      next(error);
    }
  });

  router.patch(
    '/scores/:sheetId/candidate',
    requireRoles('EvalAdmin'),
    async (req: Request<{ sheetId: string }, unknown, unknown>, res, next) => {
      const params = sheetParamsSchema.safeParse(req.params);
      const input = candidateAssociationSchema.safeParse(req.body);
      if (!params.success || !input.success) {
        next(new ValidationError('Invalid candidate association request', {
          params: params.success ? undefined : params.error.flatten(),
          body: input.success ? undefined : input.error.flatten(),
        }));
        return;
      }
      try {
        res.status(200).json(ok(
          await service.associateCandidate(params.data.sheetId, input.data.candidateId),
        ));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/scores/:sheetId/revisions',
    requireRoles('EvalAdmin', 'ExamAdmin'),
    async (req: Request<{ sheetId: string }>, res, next) => {
      const params = sheetParamsSchema.safeParse(req.params);
      if (!params.success) {
        next(new ValidationError('Invalid sheet ID', params.error.flatten()));
        return;
      }
      try {
        res.status(200).json(ok(await service.listScoreRevisions(params.data.sheetId)));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/scores/:sheetId/changes',
    requireRoles('EvalAdmin', 'ExamAdmin'),
    async (req: Request<{ sheetId: string }>, res, next) => {
      const params = sheetParamsSchema.safeParse(req.params);
      if (!params.success) {
        next(new ValidationError('Invalid sheet ID', params.error.flatten()));
        return;
      }
      try {
        res.status(200).json(ok(await service.listCandidateChanges(params.data.sheetId)));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get('/me/scores', requireRoles('Candidate'), async (req, res, next) => {
    const query = emptyQuerySchema.safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Candidate score lookup does not accept filters', query.error.flatten()));
      return;
    }
    try {
      res.status(200).json(ok(await service.listCandidateScores(principal(req).userId)));
    } catch (error) {
      next(error);
    }
  });

  router.get('/me/changes', requireRoles('Candidate'), async (req, res, next) => {
    const query = emptyQuerySchema.safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Candidate change lookup does not accept filters', query.error.flatten()));
      return;
    }
    try {
      res.status(200).json(ok(await service.listCandidateScoreChanges(principal(req).userId)));
    } catch (error) {
      next(error);
    }
  });

  return router;
}
