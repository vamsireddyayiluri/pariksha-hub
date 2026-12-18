import { Client as MinioClient } from 'minio';
import type { Readable } from 'node:stream';

export interface MinioConfig {
  endPoint: string;
  port: number;
  useSSL: boolean;
  accessKey: string;
  secretKey: string;
}

export function createMinioClient(config: MinioConfig): MinioClient {
  return new MinioClient(config);
}

/** Creates the bucket if it doesn't already exist. Idempotent. */
export async function ensureBucket(client: MinioClient, bucket: string): Promise<void> {
  const exists = await client.bucketExists(bucket);
  if (!exists) {
    await client.makeBucket(bucket);
  }
}

export async function uploadObject(
  client: MinioClient,
  bucket: string,
  objectKey: string,
  data: Buffer | Readable,
): Promise<void> {
  if (Buffer.isBuffer(data)) {
    await client.putObject(bucket, objectKey, data, data.length);
  } else {
    await client.putObject(bucket, objectKey, data);
  }
}

export async function downloadObject(
  client: MinioClient,
  bucket: string,
  objectKey: string,
): Promise<Buffer> {
  const stream = await client.getObject(bucket, objectKey);
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function checkMinioHealth(client: MinioClient): Promise<boolean> {
  try {
    await client.listBuckets();
    return true;
  } catch {
    return false;
  }
}
