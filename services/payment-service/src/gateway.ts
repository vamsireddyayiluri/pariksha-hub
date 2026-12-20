import { z } from 'zod';
import { ExternalServiceError } from '@parikshahub/shared';

export const gatewayStatusSchema = z.enum(['PENDING', 'SUCCEEDED', 'FAILED']);
export type GatewayStatus = z.infer<typeof gatewayStatusSchema>;

const createResponseSchema = z.object({
  gatewayTransactionId: z.string().min(1),
  checkoutUrl: z.string().url(),
});

const statusResponseSchema = z.object({
  gatewayTransactionId: z.string().min(1),
  status: gatewayStatusSchema,
});

const responseEnvelopeSchema = z.object({
  data: z.unknown(),
  error: z.unknown(),
});

function responseData(body: unknown): unknown {
  const envelope = responseEnvelopeSchema.safeParse(body);
  if (!envelope.success) {
    throw new ExternalServiceError('Payment gateway', envelope.error.flatten());
  }
  if (envelope.data.error !== null) {
    throw new ExternalServiceError('Payment gateway', envelope.data.error);
  }
  return envelope.data.data;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    const body: unknown = await response.json();
    return body;
  } catch (error) {
    throw new ExternalServiceError('Payment gateway', {
      reason: error instanceof Error ? error.message : 'Invalid JSON response',
    });
  }
}

export interface GatewayPaymentRequest {
  paymentId: string;
  amountPaise: number;
  correlationId: string;
}

export interface GatewayPaymentSession {
  gatewayTransactionId: string;
  checkoutUrl: string;
}

export interface PaymentGateway {
  createPayment(request: GatewayPaymentRequest): Promise<GatewayPaymentSession>;
  queryStatus(gatewayTransactionId: string, correlationId: string): Promise<GatewayStatus>;
}

export class HttpPaymentGateway implements PaymentGateway {
  constructor(
    private readonly baseUrl: string,
    private readonly callbackUrl: string,
    private readonly timeoutMs: number,
  ) {}

  async createPayment(request: GatewayPaymentRequest): Promise<GatewayPaymentSession> {
    const response = await this.request(
      `${this.baseUrl}/transactions`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-correlation-id': request.correlationId,
          'idempotency-key': request.paymentId,
        },
        body: JSON.stringify({
          paymentId: request.paymentId,
          amountPaise: request.amountPaise,
          callbackUrl: this.callbackUrl,
        }),
      },
      request.correlationId,
    );
    const body = await readJson(response);
    const parsed = createResponseSchema.safeParse(responseData(body));
    if (!parsed.success) {
      throw new ExternalServiceError('Payment gateway', parsed.error.flatten());
    }
    return parsed.data;
  }

  async queryStatus(gatewayTransactionId: string, correlationId: string): Promise<GatewayStatus> {
    const response = await this.request(
      `${this.baseUrl}/transactions/${encodeURIComponent(gatewayTransactionId)}`,
      {
        method: 'GET',
        headers: { 'x-correlation-id': correlationId },
      },
      correlationId,
    );
    const body = await readJson(response);
    const parsed = statusResponseSchema.safeParse(responseData(body));
    if (!parsed.success || parsed.data.gatewayTransactionId !== gatewayTransactionId) {
      throw new ExternalServiceError(
        'Payment gateway',
        parsed.success
          ? 'Transaction ID mismatch'
          : parsed.error.flatten(),
      );
    }
    return parsed.data.status;
  }

  private async request(url: string, init: RequestInit, correlationId: string): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new ExternalServiceError('Payment gateway', {
        correlationId,
        reason: error instanceof Error ? error.message : 'Unknown network error',
      });
    }

    if (!response.ok) {
      throw new ExternalServiceError('Payment gateway', {
        correlationId,
        statusCode: response.status,
      });
    }
    return response;
  }
}
