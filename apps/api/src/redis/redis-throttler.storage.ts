import type { ThrottlerStorage } from '@nestjs/throttler';

type ThrottlerStorageRecord = {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
};
import type Redis from 'ioredis';

const INCREMENT_SCRIPT = `
local hits = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if hits == 1 or ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
local blockTtl = redis.call('PTTL', KEYS[2])
if blockTtl > 0 then
  return { hits, ttl, 1, blockTtl }
end
if hits > tonumber(ARGV[2]) then
  redis.call('SET', KEYS[2], '1', 'PX', ARGV[3], 'NX')
  blockTtl = redis.call('PTTL', KEYS[2])
  return { hits, ttl, 1, blockTtl }
end
return { hits, ttl, 0, 0 }
`;

export class RedisThrottlerStorage implements ThrottlerStorage {
  constructor(private readonly redis: Redis) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    if (!key || !throttlerName || !Number.isSafeInteger(ttl) || ttl <= 0 ||
      !Number.isSafeInteger(limit) || limit < 1 ||
      !Number.isSafeInteger(blockDuration) || blockDuration <= 0) {
      throw new Error('Invalid rate-limit storage arguments.');
    }
    const redisKey = `chat:throttle:${throttlerName}:${key}`;
    const blockKey = `${redisKey}:blocked`;
    const raw = await this.redis.eval(
      INCREMENT_SCRIPT,
      2,
      redisKey,
      blockKey,
      String(ttl),
      String(limit),
      String(blockDuration),
    );
    if (!Array.isArray(raw) || raw.length !== 4) {
      throw new Error('Redis returned an invalid rate-limit record.');
    }
    const [hitsValue, ttlValue, blockedValue, blockTtlValue] = raw;
    const totalHits = Number(hitsValue);
    const remainingTtl = Number(ttlValue);
    const blocked = Number(blockedValue);
    const blockTtl = Number(blockTtlValue);
    if (!Number.isSafeInteger(totalHits) || totalHits < 0 ||
      !Number.isFinite(remainingTtl) || remainingTtl < 0 ||
      (blocked !== 0 && blocked !== 1) ||
      !Number.isFinite(blockTtl) || blockTtl < 0 ||
      (blocked === 1 && blockTtl <= 0)) {
      throw new Error('Redis returned an invalid rate-limit record.');
    }
    return {
      totalHits,
      timeToExpire: remainingTtl,
      isBlocked: blocked === 1,
      timeToBlockExpire: blocked === 1 ? blockTtl : 0,
    };
  }
}
