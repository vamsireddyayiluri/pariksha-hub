import { ExternalServiceError } from '@parikshahub/shared';
import { z } from 'zod';
import type {
  AllocationApplicantInput,
  AllocationPopulationRequest,
} from './types';

const populationApplicantSchema = z.object({
  id: z.string().uuid(),
  applicationAt: z.string().datetime(),
  districtPreferences: z.tuple([
    z.string().min(1),
    z.string().min(1),
    z.string().min(1),
  ]),
  requiresGroundFloorSeat: z.boolean(),
}).strict();

const populationEnvelopeSchema = z.object({
  data: z.array(populationApplicantSchema),
  error: z.unknown(),
  meta: z.object({
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
    total: z.number().int().nonnegative(),
  }),
}).strict();

export interface AllocationPopulationPage {
  items: readonly AllocationApplicantInput[];
  page: number;
  pageSize: number;
  total: number;
}

export interface CandidatePopulationClient {
  getPopulationPage(
    page: number,
    pageSize: number,
    request: AllocationPopulationRequest,
  ): Promise<AllocationPopulationPage>;
}

export class HttpCandidatePopulationClient implements CandidatePopulationClient {
  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs: number,
  ) {}

  async getPopulationPage(
    page: number,
    pageSize: number,
    request: AllocationPopulationRequest,
  ): Promise<AllocationPopulationPage> {
    const url = new URL('/admin/allocation-population', this.baseUrl);
    url.searchParams.set('page', String(page));
    url.searchParams.set('pageSize', String(pageSize));
    let response: Response;
    try {
      response = await fetch(url, {
        headers: {
          'x-correlation-id': request.correlationId,
          'x-demo-role': request.role,
          'x-demo-user-id': request.userId,
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new ExternalServiceError('Candidate service', {
        correlationId: request.correlationId,
        reason: error instanceof Error ? error.message : 'Unknown network error',
      });
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      throw new ExternalServiceError('Candidate service', {
        correlationId: request.correlationId,
        statusCode: response.status,
        reason: error instanceof Error ? error.message : 'Invalid JSON response',
      });
    }
    if (!response.ok) {
      throw new ExternalServiceError('Candidate service', {
        correlationId: request.correlationId,
        statusCode: response.status,
        response: body,
      });
    }
    const parsed = populationEnvelopeSchema.safeParse(body);
    if (!parsed.success || parsed.data.error !== null) {
      throw new ExternalServiceError('Candidate service', {
        correlationId: request.correlationId,
        reason: parsed.success ? parsed.data.error : parsed.error.flatten(),
      });
    }
    return {
      items: parsed.data.data.map((item) => ({
        ...item,
        applicationAt: new Date(item.applicationAt),
      })),
      ...parsed.data.meta,
    };
  }
}
