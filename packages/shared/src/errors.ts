/**
 * Typed error classes. Business/service-layer code throws these; the shared
 * error-handling middleware (see service-base.ts) maps them to HTTP status +
 * the response envelope. Never throw a bare Error from business logic.
 */
export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 400, 'VALIDATION_ERROR', details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Unauthorized') {
    super(message, 401, 'UNAUTHORIZED');
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Forbidden') {
    super(message, 403, 'FORBIDDEN');
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Not found') {
    super(message, 404, 'NOT_FOUND');
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 409, 'CONFLICT', details);
  }
}

export class ExternalServiceError extends AppError {
  constructor(serviceName: string, details?: unknown) {
    super(`${serviceName} is unavailable`, 502, 'UPSTREAM_ERROR', details);
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}
