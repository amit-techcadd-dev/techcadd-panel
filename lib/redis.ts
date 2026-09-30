import Redis from 'ioredis'

const g = globalThis as unknown as { redis?: Redis }
export const redis = g.redis ?? new Redis(process.env.REDIS_URL!, { maxRetriesPerRequest: 2, lazyConnect: true })
if (process.env.NODE_ENV !== 'production') g.redis = redis

/** Fixed-window counter. Returns true while the caller is still under `limit`. Fails open if Redis is down. */
export async function underLimit(key: string, limit: number, windowSec: number): Promise<boolean> {
  try {
    const n = await redis.incr(key)
    if (n === 1) await redis.expire(key, windowSec)
    return n <= limit
  } catch {
    return true
  }
}
export const clearLimit = (key: string) => redis.del(key).catch(() => {})
