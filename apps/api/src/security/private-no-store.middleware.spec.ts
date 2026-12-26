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
    expect(response.setHeader).toHaveBeenNthCalledWith(8, 'Content-Security-Policy', "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    expect(response.setHeader).toHaveBeenNthCalledWith(9, 'X-DNS-Prefetch-Control', 'off');
    expect(response.setHeader).toHaveBeenNthCalledWith(10, 'X-Permitted-Cross-Domain-Policies', 'none');
    expect(next).toHaveBeenCalledTimes(1);
  });
});
