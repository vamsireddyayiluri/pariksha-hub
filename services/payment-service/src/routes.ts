import { Router, type Request } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { z } from 'zod';
import {
  ok,
  requireRoles,
  UnauthorizedError,
  ValidationError,
  type DemoPrincipal,
} from '@parikshahub/shared';
import type { PaymentService } from './service';
import { gatewayStatusSchema } from './gateway';

const createPaymentSchema = z.object({
  applicantId: z.string().uuid(),
});

const paymentIdParamsSchema = z.object({
  paymentId: z.string().uuid(),
});

const callbackSchema = z.object({
  paymentId: z.string().uuid(),
  gatewayTransactionId: z.string().min(1),
  status: gatewayStatusSchema,
  createdAt: z.string().datetime(),
});

const listPaymentsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
  applicantId: z.string().uuid().optional(),
  status: z.enum(['PENDING', 'SUCCEEDED', 'FAILED', 'WAIVED', 'REFUNDED']).optional(),
  search: z.string().trim().min(1).max(160).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
}).strict().refine(
  (value) => !value.from || !value.to || value.from <= value.to,
  { message: 'from must be before to' },
);

function principal(req: Request): DemoPrincipal {
  if (!req.principal) throw new UnauthorizedError('Authentication required');
  return req.principal;
}

export function createPaymentRouter(paymentService: PaymentService): Router {
  const router = Router();

  router.post(
    '/exam-fee',
    requireRoles('Candidate'),
    async (req: Request<ParamsDictionary, unknown, unknown>, res, next) => {
      const input = createPaymentSchema.safeParse(req.body);
      if (!input.success) {
        next(new ValidationError('Invalid exam-fee payment request', input.error.flatten()));
        return;
      }
      try {
        paymentService.assertApplicant(input.data.applicantId, principal(req).userId);
        const result = await paymentService.createExamFee(input.data.applicantId, req.correlationId);
        res.status(200).json(ok(result));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get('/me', requireRoles('Candidate'), async (req, res, next) => {
    const query = z.object({}).strict().safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid query parameters', query.error.flatten()));
      return;
    }
    try {
      res.status(200).json(ok(await paymentService.listOwnPayments(principal(req).userId)));
    } catch (error) {
      next(error);
    }
  });

  router.get('/', requireRoles('ExamAdmin'), async (req, res, next) => {
    const query = listPaymentsQuerySchema.safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid payment filters', query.error.flatten()));
      return;
    }
    try {
      const result = await paymentService.listPayments(query.data);
      res.status(200).json(ok(result.items, {
        page: query.data.page,
        pageSize: query.data.pageSize,
        total: result.total,
      }));
    } catch (error) {
      next(error);
    }
  });

  router.get(
    '/:paymentId',
    requireRoles('Candidate', 'ExamAdmin'),
    async (req: Request<{ paymentId: string }>, res, next) => {
    const params = paymentIdParamsSchema.safeParse(req.params);
    if (!params.success) {
      next(new ValidationError('Invalid payment ID', params.error.flatten()));
      return;
    }
    try {
      const actor = principal(req);
      const result = actor.role === 'Candidate'
        ? await paymentService.getOwnPayment(params.data.paymentId, actor.userId)
        : await paymentService.getPayment(params.data.paymentId);
      res.status(200).json(ok(result));
    } catch (error) {
      next(error);
    }
    },
  );

  router.post(
    '/gateway/callback',
    async (req: Request<ParamsDictionary, unknown, unknown>, res, next) => {
      const input = callbackSchema.safeParse(req.body);
      if (!input.success) {
        next(new ValidationError('Invalid payment-gateway callback', input.error.flatten()));
        return;
      }
      try {
        const payment = await paymentService.handleGatewayCallback(input.data, req.correlationId);
        res.status(200).json(ok(payment));
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
