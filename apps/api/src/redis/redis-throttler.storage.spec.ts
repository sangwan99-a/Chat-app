import { RedisThrottlerStorage } from './redis-throttler.storage';
import type Redis from 'ioredis';

describe('RedisThrottlerStorage', () => {
  it('uses atomic hit and independent block keys', async () => {
    const evalScript = jest.fn().mockResolvedValue([4, 48_000, 1, 12_000]);
    const redis = { eval: evalScript } as unknown as Redis;
    const storage = new RedisThrottlerStorage(redis);

    await expect(storage.increment('client-ip', 60_000, 3, 12_000, 'default')).resolves.toEqual({
      totalHits: 4,
      timeToExpire: 48_000,
      isBlocked: true,
      timeToBlockExpire: 12_000,
    });

    expect(evalScript).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('SET', KEYS[2]"),
      2,
      'chat:throttle:default:client-ip',
      'chat:throttle:default:client-ip:blocked',
      '60000',
      '3',
      '12000',
    );
    expect(evalScript.mock.calls[0][0]).toContain("'NX'");
    expect(evalScript.mock.calls[0][0]).toContain("redis.call('PTTL', KEYS[2])");
  });

  it('returns an unblocked record before the configured limit is exceeded', async () => {
    const redis = { eval: jest.fn().mockResolvedValue([2, 45_000, 0, 0]) } as unknown as Redis;
    const storage = new RedisThrottlerStorage(redis);

    await expect(storage.increment('user-id', 60_000, 3, 60_000, 'default')).resolves.toEqual({
      totalHits: 2,
      timeToExpire: 45_000,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
  });

  it('does not use the hit-window TTL as the block TTL', async () => {
    const redis = { eval: jest.fn().mockResolvedValue([8, 37_000, 1, 2_500]) } as unknown as Redis;
    const storage = new RedisThrottlerStorage(redis);

    await expect(storage.increment('ip', 60_000, 3, 12_000, 'default')).resolves.toMatchObject({
      timeToExpire: 37_000,
      isBlocked: true,
      timeToBlockExpire: 2_500,
    });
  });

  it('rejects malformed Redis responses rather than returning invalid throttle state', async () => {
    const redis = { eval: jest.fn().mockResolvedValue([NaN, -1, 2, 0]) } as unknown as Redis;
    const storage = new RedisThrottlerStorage(redis);

    await expect(storage.increment('ip', 60_000, 3, 12_000, 'default'))
      .rejects.toThrow('invalid rate-limit record');
  });

  it('rejects invalid limiter configuration before contacting Redis', async () => {
    const evalScript = jest.fn();
    const storage = new RedisThrottlerStorage({ eval: evalScript } as unknown as Redis);

    await expect(storage.increment('ip', 0, 3, 12_000, 'default'))
      .rejects.toThrow('Invalid rate-limit storage arguments');
    expect(evalScript).not.toHaveBeenCalled();
  });

  it('propagates Redis failures so the global API throttle cannot silently fail open', async () => {
    const redis = { eval: jest.fn().mockRejectedValue(new Error('Redis unavailable')) } as unknown as Redis;
    const storage = new RedisThrottlerStorage(redis);

    await expect(storage.increment('ip', 60_000, 3, 12_000, 'default'))
      .rejects.toThrow('Redis unavailable');
  });
});
