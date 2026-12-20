import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { ForbiddenError, UnauthorizedError } from './errors';

export const DEMO_ROLES = ['Candidate', 'ExamAdmin', 'ScanOperator', 'EvalAdmin'] as const;
export type DemoRole = (typeof DEMO_ROLES)[number];

export interface DemoPrincipal {
  role: DemoRole;
  userId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      principal?: DemoPrincipal;
    }
  }
}

const roleSchema = z.enum(DEMO_ROLES);
const candidateUserIdSchema = z.string().uuid();
const userIdSchema = z.string().trim().min(1).max(120);

export interface DemoAuthOptions {
  enabled: boolean;
}

export function demoAuthMiddleware(options: DemoAuthOptions) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!options.enabled) {
      next();
      return;
    }

    const role = roleSchema.safeParse(req.header('x-demo-role'));
    const userId = userIdSchema.safeParse(req.header('x-demo-user-id'));
    if (!role.success || !userId.success) {
      next(new UnauthorizedError('Missing or invalid demo authentication headers'));
      return;
    }
    if (role.data === 'Candidate' && !candidateUserIdSchema.safeParse(userId.data).success) {
      next(new UnauthorizedError('Candidate x-demo-user-id must be a UUID'));
      return;
    }

    req.principal = { role: role.data, userId: userId.data };
    next();
  };
}

export function requireRoles(...roles: readonly DemoRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.principal) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }
    if (!roles.includes(req.principal.role)) {
      next(new ForbiddenError('This role cannot access the requested resource'));
      return;
    }
    next();
  };
}
