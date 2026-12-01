import { RedisThrottlerStorage } from './redis-throttler.storage';
import type Redis from 'ioredis';

describe('RedisThrottlerStorage', () => {
  it('uses an atomic Redis script and returns the throttle record', async () => {
    const evalScript = jest.fn().mockResolvedValue([4, 12_000, 1]);
    const redis = { eval: evalScript } as unknown as Redis;
    const storage = new RedisThrottlerStorage(redis);

    await expect(storage.increment('client-ip', 60_000, 3, 12_000, 'default')).resolves.toEqual({
      totalHits: 4,
      timeToExpire: 12_000,
      isBlocked: true,
      timeToBlockExpire: 12_000,
    });

    expect(evalScript).toHaveBeenCalledWith(
      expect.stringContaining('redis.call(\'INCR\''),
      1,
      'chat:throttle:default:client-ip',
      '60000',
      '3',
      '12000',
    );
  });

  it('reports no block before the configured limit is exceeded', async () => {
    const redis = { eval: jest.fn().mockResolvedValue([2, 45_000, 0]) } as unknown as Redis;
    const storage = new RedisThrottlerStorage(redis);

    await expect(storage.increment('user-id', 60_000, 3, 60_000, 'default')).resolves.toEqual({
      totalHits: 2,
      timeToExpire: 45_000,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
  });
});
