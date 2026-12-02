import { UsersService } from './users.service';

describe('UsersService', () => {
  let prisma: any;
  let service: UsersService;

  beforeEach(() => {
    prisma = { user: { findMany: jest.fn().mockResolvedValue([]) } };
    service = new UsersService(prisma);
  });

  it('returns no results for a query shorter than three characters', async () => {
    await expect(service.search('me', ' ab ')).resolves.toEqual({ users: [] });
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('searches username prefixes and display names without exposing private fields', async () => {
    prisma.user.findMany.mockResolvedValue([{
      id: 'other-user',
      username: 'alice',
      displayName: 'Alice Example',
      avatarKey: null,
    }]);

    await expect(service.search('current-user', 'Ali')).resolves.toEqual({
      users: [{
        id: 'other-user',
        username: 'alice',
        displayName: 'Alice Example',
        avatarKey: null,
      }],
    });
    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: {
        id: { not: 'current-user' },
        OR: [
          { username: { startsWith: 'ali' } },
          { displayName: { contains: 'Ali', mode: 'insensitive' } },
        ],
      },
      orderBy: [{ username: 'asc' }],
      take: 20,
      select: { id: true, username: true, displayName: true, avatarKey: true },
    });
  });

  it('limits results to twenty users', async () => {
    await service.search('me', 'alice');
    expect(prisma.user.findMany.mock.calls[0][0].take).toBe(20);
  });
});
