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
    expect(next).toHaveBeenCalledTimes(1);
  });
});
