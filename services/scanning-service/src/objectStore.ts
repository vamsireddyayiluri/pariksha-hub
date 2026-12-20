import { ExternalServiceError } from '@parikshahub/shared';
import type { Readable } from 'node:stream';
import type { ObjectStore } from './types';

interface MinioLikeClient {
  getObject(bucket: string, objectKey: string): Promise<Readable>;
  putObject(bucket: string, objectKey: string, data: Buffer, size: number): Promise<unknown>;
}

export class MinioObjectStore implements ObjectStore {
  constructor(
    private readonly client: MinioLikeClient,
    private readonly bucket: string,
  ) {}

  async readIfPresent(objectKey: string): Promise<Buffer | null> {
    try {
      const stream = await this.client.getObject(this.bucket, objectKey);
      const chunks: Buffer[] = [];
      for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    } catch (error) {
      if (hasErrorCode(error, 'NoSuchKey', 404, 404)) {
        return null;
      }
      throw new ExternalServiceError('MinIO', error);
    }
  }

  async put(objectKey: string, data: Buffer): Promise<void> {
    try {
      await this.client.putObject(this.bucket, objectKey, data, data.length);
    } catch (error) {
      throw new ExternalServiceError('MinIO', error);
    }
  }
}

function hasErrorCode(error: unknown, code: string, statusCode: number, httpCode: number): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const candidate = error as { code?: unknown; statusCode?: unknown; httpStatusCode?: unknown };
  return candidate.code === code ||
    candidate.statusCode === statusCode ||
    candidate.httpStatusCode === httpCode;
}
