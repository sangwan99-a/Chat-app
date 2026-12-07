import { RedisService } from './redis.service';

const mockConnections: any[] = [];
let mockCreateConnection: jest.Mock;

jest.mock('ioredis', () => ({
  __esModule: true,
  default: jest.fn((...args: unknown[]) => mockCreateConnection(...args)),
}));

describe('RedisService revocation pub/sub', () => {
  let service: RedisService;
  let config: { get: jest.Mock };

  beforeEach(() => {
    mockConnections.length = 0;
    mockCreateConnection = jest.fn(() => {
      const handlers = new Map<string, (...args: any[]) => void>();
      const connection: any = {
        status: 'ready',
        handlers,
        on: jest.fn((event: string, handler: (...args: any[]) => void) => {
          handlers.set(event, handler);
          return connection;
        }),
        duplicate: jest.fn(() => mockCreateConnection()),
        connect: jest.fn().mockResolvedValue('OK'),
        ping: jest.fn().mockResolvedValue('PONG'),
        subscribe: jest.fn().mockResolvedValue(1),
        publish: jest.fn().mockResolvedValue(1),
        quit: jest.fn().mockResolvedValue('OK'),
      };
      mockConnections.push(connection);
      return connection;
    });
    config = { get: jest.fn().mockReturnValue('redis://localhost:6379') };
    service = new RedisService(config as any);
  });

  it('uses a dedicated publisher and subscriber for installation revocations', async () => {
    await service.onModuleInit();

    expect(mockConnections).toHaveLength(5);
    expect(mockConnections[4].subscribe).toHaveBeenCalledWith('chat:installation-revoked');
    expect(mockConnections.every((connection) => connection.connect.mock.calls.length === 1)).toBe(true);
    expect(mockConnections.every((connection) => connection.ping.mock.calls.length === 1)).toBe(true);

    await service.publishInstallationRevoked('user-1', 'installation-1');
    expect(mockConnections[3].publish).toHaveBeenCalledWith(
      'chat:installation-revoked',
      JSON.stringify({ userId: 'user-1', installationId: 'installation-1' }),
    );
    expect(mockConnections[2].publish).not.toHaveBeenCalled();
  });

  it('delivers valid revocation events and isolates failing listeners', () => {
    const first = jest.fn(() => { throw new Error('listener failed'); });
    const second = jest.fn();
    service.onInstallationRevoked(first);
    const unsubscribe = service.onInstallationRevoked(second);
    const onMessage = mockConnections[4].handlers.get('message');

    onMessage('unrelated-channel', JSON.stringify({ userId: 'user-1', installationId: 'installation-1' }));
    onMessage('chat:installation-revoked', '{malformed');
    onMessage('chat:installation-revoked', JSON.stringify({ userId: 42, installationId: 'installation-1' }));
    onMessage('chat:installation-revoked', JSON.stringify({ userId: 'user-1', installationId: 'installation-1' }));

    expect(first).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledWith({ userId: 'user-1', installationId: 'installation-1' });
    expect(second).toHaveBeenCalledTimes(1);

    unsubscribe();
    onMessage('chat:installation-revoked', JSON.stringify({ userId: 'user-2', installationId: 'installation-2' }));
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('closes every Redis connection during module shutdown', async () => {
    await service.onModuleDestroy();
    expect(mockConnections).toHaveLength(5);
    expect(mockConnections.every((connection) => connection.quit.mock.calls.length === 1)).toBe(true);
  });
});
