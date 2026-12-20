import { Router, type Request } from 'express';
import {
  ok,
  requireRoles,
  UnauthorizedError,
  ValidationError,
  type DemoPrincipal,
} from '@parikshahub/shared';
import type { CandidateService } from './service';
import {
  allocationPopulationQuerySchema,
  applicantParamsSchema,
  approveWaiverSchema,
  createApplicationSchema,
  emptyBodySchema,
  emptyQuerySchema,
  listApplicantsQuerySchema,
  rejectWaiverSchema,
  updateApplicationSchema,
  waiverRequestSchema,
} from './validation';

function principal(req: Request): DemoPrincipal {
  if (!req.principal) {
    throw new UnauthorizedError('Authentication required');
  }
  return req.principal;
}

export function createCandidateRouter(service: CandidateService): Router {
  const router = Router();
  router.use(requireRoles('Candidate'));

  router.post('/', async (req, res, next) => {
    const query = emptyQuerySchema.safeParse(req.query);
    const input = createApplicationSchema.safeParse(req.body);
    if (!query.success || !input.success) {
      next(
        new ValidationError('Invalid application', {
          query: query.success ? undefined : query.error.flatten(),
          body: input.success ? undefined : input.error.flatten(),
        }),
      );
      return;
    }
    try {
      res.status(201).json(ok(await service.create(principal(req).userId, input.data)));
    } catch (error) {
      next(error);
    }
  });

  router.get('/me', async (req, res, next) => {
    const query = emptyQuerySchema.safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid query parameters', query.error.flatten()));
      return;
    }
    try {
      res.status(200).json(ok(await service.getOwn(principal(req).userId)));
    } catch (error) {
      next(error);
    }
  });

  router.patch('/me', async (req, res, next) => {
    const query = emptyQuerySchema.safeParse(req.query);
    const input = updateApplicationSchema.safeParse(req.body);
    if (!query.success || !input.success) {
      next(
        new ValidationError('Invalid application update', {
          query: query.success ? undefined : query.error.flatten(),
          body: input.success ? undefined : input.error.flatten(),
        }),
      );
      return;
    }
    try {
      res.status(200).json(ok(await service.update(principal(req).userId, input.data)));
    } catch (error) {
      next(error);
    }
  });

  router.post('/me/submit', async (req, res, next) => {
    const query = emptyQuerySchema.safeParse(req.query);
    const body = emptyBodySchema.safeParse(req.body);
    if (!query.success || !body.success) {
      next(
        new ValidationError('Invalid submission request', {
          query: query.success ? undefined : query.error.flatten(),
          body: body.success ? undefined : body.error.flatten(),
        }),
      );
      return;
    }
    try {
      res.status(200).json(ok(await service.submit(principal(req).userId)));
    } catch (error) {
      next(error);
    }
  });

  router.post('/me/waiver', async (req, res, next) => {
    const query = emptyQuerySchema.safeParse(req.query);
    const input = waiverRequestSchema.safeParse(req.body);
    if (!query.success || !input.success) {
      next(
        new ValidationError('Invalid fee-waiver request', {
          query: query.success ? undefined : query.error.flatten(),
          body: input.success ? undefined : input.error.flatten(),
        }),
      );
      return;
    }
    try {
      res
        .status(202)
        .json(ok(await service.requestWaiver(principal(req).userId, input.data.reason)));
    } catch (error) {
      next(error);
    }
  });

  router.get('/me/payment-summary', async (req, res, next) => {
    const query = emptyQuerySchema.safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid query parameters', query.error.flatten()));
      return;
    }
    try {
      res.status(200).json(ok(await service.paymentSummary(principal(req).userId)));
    } catch (error) {
      next(error);
    }
  });

  router.get('/me/summary', async (req, res, next) => {
    const query = emptyQuerySchema.safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid query parameters', query.error.flatten()));
      return;
    }
    try {
      res.status(200).json(ok(await service.summary(principal(req).userId)));
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export function createCandidateAdminRouter(service: CandidateService): Router {
  const router = Router();
  router.use(requireRoles('ExamAdmin'));

  router.get('/applicants', async (req, res, next) => {
    const query = listApplicantsQuerySchema.safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid applicant filters', query.error.flatten()));
      return;
    }
    try {
      const result = await service.listApplicants(query.data);
      res.status(200).json(
        ok(result.items, {
          page: query.data.page,
          pageSize: query.data.pageSize,
          total: result.total,
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.get('/applicants/:applicantId', async (req, res, next) => {
    const query = emptyQuerySchema.safeParse(req.query);
    const params = applicantParamsSchema.safeParse(req.params);
    if (!query.success || !params.success) {
      next(
        new ValidationError('Invalid applicant detail request', {
          query: query.success ? undefined : query.error.flatten(),
          params: params.success ? undefined : params.error.flatten(),
        }),
      );
      return;
    }
    try {
      res.status(200).json(ok(await service.getApplicantForAdmin(params.data.applicantId)));
    } catch (error) {
      next(error);
    }
  });

  router.get('/allocation-population', async (req, res, next) => {
    const query = allocationPopulationQuerySchema.safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid allocation-population request', query.error.flatten()));
      return;
    }
    try {
      const result = await service.listAllocationPopulation(
        query.data.page,
        query.data.pageSize,
      );
      res.status(200).json(ok(result.items, {
        page: query.data.page,
        pageSize: query.data.pageSize,
        total: result.total,
      }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/waivers', async (req, res, next) => {
    const query = listApplicantsQuerySchema.safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid waiver filters', query.error.flatten()));
      return;
    }
    try {
      const result = await service.listWaiverRequests(query.data);
      res.status(200).json(
        ok(result.items, {
          page: query.data.page,
          pageSize: query.data.pageSize,
          total: result.total,
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.post('/waivers/:applicantId/approve', async (req, res, next) => {
    const query = emptyQuerySchema.safeParse(req.query);
    const params = applicantParamsSchema.safeParse(req.params);
    const input = approveWaiverSchema.safeParse(req.body);
    if (!query.success || !params.success || !input.success) {
      next(
        new ValidationError('Invalid waiver approval request', {
          query: query.success ? undefined : query.error.flatten(),
          params: params.success ? undefined : params.error.flatten(),
          body: input.success ? undefined : input.error.flatten(),
        }),
      );
      return;
    }
    try {
      res
        .status(200)
        .json(
          ok(
            await service.approveWaiver(
              params.data.applicantId,
              principal(req).userId,
              input.data.note,
              req.correlationId,
            ),
          ),
        );
    } catch (error) {
      next(error);
    }
  });

  router.post('/waivers/:applicantId/reject', async (req, res, next) => {
    const query = emptyQuerySchema.safeParse(req.query);
    const params = applicantParamsSchema.safeParse(req.params);
    const input = rejectWaiverSchema.safeParse(req.body);
    if (!query.success || !params.success || !input.success) {
      next(
        new ValidationError('Invalid waiver rejection request', {
          query: query.success ? undefined : query.error.flatten(),
          params: params.success ? undefined : params.error.flatten(),
          body: input.success ? undefined : input.error.flatten(),
        }),
      );
      return;
    }
    try {
      res
        .status(200)
        .json(
          ok(
            await service.rejectWaiver(
              params.data.applicantId,
              principal(req).userId,
              input.data.reason,
            ),
          ),
        );
    } catch (error) {
      next(error);
    }
  });

  return router;
}
