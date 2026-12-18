/**
 * Every HTTP response uses this shape: exactly one of `data`/`error` is set.
 * Never return an ad hoc shape from a route.
 */
export interface ResponseEnvelope<T = unknown> {
  data: T | null;
  error: { code: string; message: string; details?: unknown } | null;
  meta: Record<string, unknown>;
}

export function ok<T>(data: T, meta: Record<string, unknown> = {}): ResponseEnvelope<T> {
  return { data, error: null, meta };
}

export function fail(
  code: string,
  message: string,
  details?: unknown,
  meta: Record<string, unknown> = {},
): ResponseEnvelope<never> {
  return { data: null, error: { code, message, details }, meta };
}
