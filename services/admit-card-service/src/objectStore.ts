import { ExternalServiceError } from '@parikshahub/shared';
import type { Readable } from 'node:stream';

interface MinioLikeClient {
  getObject(bucket: string, objectKey: string): Promise<Readable>;
}

export interface AdmitCardObjectStore {
  get(objectKey: string): Promise<Readable>;
}

export class MinioAdmitCardObjectStore implements AdmitCardObjectStore {
  constructor(
    private readonly client: MinioLikeClient,
    private readonly bucket: string,
  ) {}

  async get(objectKey: string): Promise<Readable> {
    try {
      return await this.client.getObject(this.bucket, objectKey);
    } catch (error) {
      throw new ExternalServiceError('MinIO', error);
    }
  }
}

