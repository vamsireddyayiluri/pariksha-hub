export interface ApiEnvelope<T> {
  data: T | null;
  error: { code: string; message: string; details?: unknown } | null;
  meta: Record<string, unknown>;
}

export type DemoRole = 'Candidate' | 'ExamAdmin' | 'ScanOperator' | 'EvalAdmin';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const serviceBaseUrls = {
  candidate: import.meta.env.VITE_CANDIDATE_SERVICE_URL ?? 'http://localhost:4001',
  payment: import.meta.env.VITE_PAYMENT_SERVICE_URL ?? 'http://localhost:4002',
  allocation: import.meta.env.VITE_ALLOCATION_SERVICE_URL ?? 'http://localhost:4003',
  admitCards: import.meta.env.VITE_ADMIT_CARD_SERVICE_URL ?? 'http://localhost:4004',
  scanning: import.meta.env.VITE_SCANNING_SERVICE_URL ?? 'http://localhost:4005',
  scoring: import.meta.env.VITE_SCORING_SERVICE_URL ?? 'http://localhost:4006',
} as const;

export type ServiceName = keyof typeof serviceBaseUrls;

const roleKey = 'parikshahub.demo.role';
const userKey = 'parikshahub.demo.user-id';
const candidateKey = 'parikshahub.demo.candidate-ids';

export function getDemoRole(): DemoRole {
  const value = localStorage.getItem(roleKey);
  return value === 'Candidate' || value === 'ScanOperator' || value === 'EvalAdmin'
    ? value
    : 'ExamAdmin';
}

export function getDemoUserId(role = getDemoRole()): string {
  const value = localStorage.getItem(`${userKey}.${role}`);
  if (value) return value;
  const generated = role === 'Candidate' ? getCandidateIds()[0]! : `demo-${role.toLowerCase()}`;
  localStorage.setItem(`${userKey}.${role}`, generated);
  return generated;
}

export function setDemoIdentity(role: DemoRole, userId: string): void {
  localStorage.setItem(roleKey, role);
  localStorage.setItem(`${userKey}.${role}`, userId);
}

export function getCandidateIds(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(candidateKey) ?? '[]');
    if (Array.isArray(parsed) && parsed.length > 0 && parsed.every(isUuid)) return parsed;
  } catch {
    // Replace malformed local demo state with a valid generated candidate.
  }
  const generated = crypto.randomUUID();
  localStorage.setItem(candidateKey, JSON.stringify([generated]));
  return [generated];
}

export function addCandidateId(): string {
  const generated = crypto.randomUUID();
  const ids = [...getCandidateIds(), generated];
  localStorage.setItem(candidateKey, JSON.stringify(ids));
  return generated;
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function authHeaders(): HeadersInit {
  const role = getDemoRole();
  return {
    'x-demo-role': role,
    'x-demo-user-id': getDemoUserId(role),
  };
}

export async function requestPage<T>(
  service: ServiceName,
  path: string,
  init: RequestInit = {},
): Promise<{ data: T; meta: Record<string, unknown> }> {
  const headers = new Headers(init.headers);
  headers.set('content-type', headers.get('content-type') ?? 'application/json');
  for (const [key, value] of Object.entries(authHeaders())) headers.set(key, value);
  let response: Response;
  try {
    response = await fetch(`${serviceBaseUrls[service]}${path}`, { ...init, headers });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : 'Network request failed';
    throw new ApiError(message, 0, 'NETWORK_ERROR', cause);
  }
  let envelope: ApiEnvelope<T>;
  try {
    envelope = await response.json() as ApiEnvelope<T>;
  } catch {
    throw new ApiError(
      response.ok ? 'The service returned an invalid response.' : `Request failed (${response.status})`,
      response.status,
      'INVALID_RESPONSE',
    );
  }
  if (!response.ok || envelope.error || envelope.data === null) {
    throw new ApiError(
      envelope.error?.message ?? `Request failed (${response.status})`,
      response.status,
      envelope.error?.code ?? 'REQUEST_FAILED',
      envelope.error?.details,
    );
  }
  return { data: envelope.data, meta: envelope.meta };
}

export function request<T>(
  service: ServiceName,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  return requestPage<T>(service, path, init).then((result) => result.data);
}

export async function download(
  service: ServiceName,
  path: string,
  fallbackName: string,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${serviceBaseUrls[service]}${path}`, { headers: authHeaders() });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : 'Network request failed';
    throw new ApiError(message, 0, 'NETWORK_ERROR', cause);
  }
  if (!response.ok) {
    let message = `Download failed (${response.status})`;
    let code = 'DOWNLOAD_FAILED';
    try {
      const envelope = await response.json() as ApiEnvelope<unknown>;
      message = envelope.error?.message ?? message;
      code = envelope.error?.code ?? code;
    } catch {
      // A failed PDF response does not have to contain JSON.
    }
    throw new ApiError(message, response.status, code);
  }
  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition');
  const match = disposition?.match(/filename="([^"]+)"/i);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = match?.[1] ?? fallbackName;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function isApiErrorStatus(error: unknown, status: number): boolean {
  return error instanceof ApiError && error.status === status;
}

export function apiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Session expired';
    if (error.status === 403) return 'Access denied';
    if (error.status === 404) return 'Not found';
    return error.message;
  }
  return error instanceof Error ? error.message : 'The operation failed.';
}
