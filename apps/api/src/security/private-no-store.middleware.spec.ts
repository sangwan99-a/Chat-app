import { privateNoStore } from './private-no-store.middleware';

describe('privateNoStore middleware', () => {
  it('marks every API response as private and non-cacheable', () => {
    const response = { setHeader: jest.fn() };
    const next = jest.fn();

    privateNoStore({} as any, response as any, next);

    expect(response.setHeader).toHaveBeenNthCalledWith(1,
      'Cache-Control', 'private, no-store, max-age=0');
    expect(response.setHeader).toHaveBeenNthCalledWith(2, 'Pragma', 'no-cache');
    expect(response.setHeader).toHaveBeenNthCalledWith(3, 'Expires', '0');
    expect(response.setHeader).toHaveBeenNthCalledWith(4, 'X-Content-Type-Options', 'nosniff');
    expect(response.setHeader).toHaveBeenNthCalledWith(5, 'X-Frame-Options', 'DENY');
    expect(response.setHeader).toHaveBeenNthCalledWith(6, 'Referrer-Policy', 'no-referrer');
    expect(response.setHeader).toHaveBeenNthCalledWith(7, 'Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    expect(next).toHaveBeenCalledTimes(1);
  });
});
