import Redis from 'ioredis';

export type RedisClient = Redis;

export function createRedisClient(url: string): RedisClient {
  return new Redis(url, {
    lazyConnect: false,
    maxRetriesPerRequest: 3,
  });
}

export async function checkRedisHealth(client: RedisClient): Promise<boolean> {
  try {
    const reply = await client.ping();
    return reply === 'PONG';
  } catch {
    return false;
  }
}
