import { Router, type Request } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { requireRoles, UnauthorizedError, ValidationError, ok, type DemoPrincipal } from '@parikshahub/shared';
import { z } from 'zod';
import type { ScanningService } from './service';

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/);
const base64Schema = z.string()
  .min(1)
  .max(16 * 1024 * 1024)
  .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/);

const manifestChunkSchema = z.object({
  chunkIndex: z.number().int().nonnegative(),
  checksum: sha256Schema,
  sizeBytes: z.number().int().positive(),
}).strict();

const createBatchSchema = z.object({
  hubId: z.string().min(1).max(80),
  batchKey: z.string().min(1).max(160),
  manifestHash: sha256Schema,
  chunks: z.array(manifestChunkSchema).min(1).max(100_000),
}).strict().superRefine((input, ctx) => {
  const seen = new Set<number>();
  for (const chunk of input.chunks) {
    if (seen.has(chunk.chunkIndex)) {
      ctx.addIssue({ code: 'custom', message: 'Chunk indexes must be unique' });
    }
    seen.add(chunk.chunkIndex);
  }
  for (let index = 0; index < input.chunks.length; index += 1) {
    if (!seen.has(index)) {
      ctx.addIssue({ code: 'custom', message: 'Chunk indexes must be contiguous from zero' });
      break;
    }
  }
});

const chunkSchema = z.object({
  chunkIndex: z.number().int().nonnegative(),
  checksum: sha256Schema,
  sizeBytes: z.number().int().positive(),
  dataBase64: base64Schema,
}).strict();

const batchParamsSchema = z.object({
  batchId: z.string().uuid(),
}).strict();

const listBatchesQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
  hubId: z.string().trim().min(1).max(80).optional(),
  batchKey: z.string().trim().min(1).max(160).optional(),
  status: z.enum(['RECEIVING', 'ASSEMBLING', 'COMPLETE', 'FAILED']).optional(),
}).strict();

export function createScanningRouter(scanningService: ScanningService): Router {
  const router = Router();

  router.post(
    '/batches',
    requireRoles('ScanOperator', 'ExamAdmin'),
    async (req: Request<ParamsDictionary, unknown, unknown>, res, next) => {
      const input = createBatchSchema.safeParse(req.body);
      if (!input.success) {
        next(new ValidationError('Invalid chunk manifest', input.error.flatten()));
        return;
      }
      try {
        const result = await scanningService.createBatch(input.data, {
          correlationId: req.correlationId,
        }, scanningActor(req));
        res.status(200).json(ok(result));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get('/batches', requireRoles('ScanOperator', 'ExamAdmin'), async (req, res, next) => {
    const query = listBatchesQuerySchema.safeParse(req.query);
    if (!query.success) {
      next(new ValidationError('Invalid upload-batch filters', query.error.flatten()));
      return;
    }
    try {
      const result = await scanningService.listBatches(query.data, scanningActor(req));
      res.status(200).json(ok(result.items, {
        page: query.data.page,
        pageSize: query.data.pageSize,
        total: result.total,
      }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/batches/:batchId', requireRoles('ScanOperator', 'ExamAdmin'), async (req, res, next) => {
    const params = batchParamsSchema.safeParse(req.params);
    if (!params.success) {
      next(new ValidationError('Invalid batch ID', params.error.flatten()));
      return;
    }
    try {
      res.status(200).json(ok(await scanningService.getProgress(params.data.batchId, scanningActor(req))));
    } catch (error) {
      next(error);
    }
  });

  router.put('/batches/:batchId/chunks', requireRoles('ScanOperator', 'ExamAdmin'), async (req, res, next) => {
    const params = batchParamsSchema.safeParse(req.params);
    const input = chunkSchema.safeParse(req.body);
    if (!params.success || !input.success) {
      const details = !params.success
        ? params.error.flatten()
        : input.success
          ? undefined
          : input.error.flatten();
      next(new ValidationError('Invalid chunk upload', details));
      return;
    }
    try {
      const result = await scanningService.uploadChunk(params.data.batchId, input.data, scanningActor(req));
      res.status(200).json(ok(result));
    } catch (error) {
      next(error);
    }
  });

  router.post('/batches/:batchId/complete', requireRoles('ScanOperator', 'ExamAdmin'), async (req, res, next) => {
    const params = batchParamsSchema.safeParse(req.params);
    if (!params.success) {
      next(new ValidationError('Invalid batch ID', params.error.flatten()));
      return;
    }
    try {
      const result = await scanningService.completeBatch(params.data.batchId, {
        correlationId: req.correlationId,
      }, scanningActor(req));
      res.status(202).json(ok(result));
    } catch (error) {
      next(error);
    }
  });

  return router;
}

function scanningActor(req: Request): DemoPrincipal & { role: 'ScanOperator' | 'ExamAdmin' } {
  if (!req.principal) throw new UnauthorizedError('Authentication required');
  if (req.principal.role !== 'ScanOperator' && req.principal.role !== 'ExamAdmin') {
    throw new UnauthorizedError('Scanning role required');
  }
  return { ...req.principal, role: req.principal.role };
}
