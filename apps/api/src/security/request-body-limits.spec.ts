import {
  API_JSON_BODY_LIMIT,
  API_JSON_BODY_LIMIT_BYTES,
  MAX_MLS_KEY_PACKAGE_BASE64_LENGTH,
  MAX_MLS_KEY_PACKAGE_COUNT,
} from './request-body-limits';

describe('API JSON request body limit', () => {
  it('accepts the largest valid MLS KeyPackage publication batch', () => {
    const largestValidBatch = JSON.stringify({
      keyPackages: Array.from(
        { length: MAX_MLS_KEY_PACKAGE_COUNT },
        () => 'A'.repeat(MAX_MLS_KEY_PACKAGE_BASE64_LENGTH),
      ),
    });

    expect(Buffer.byteLength(largestValidBatch, 'utf8')).toBeLessThanOrEqual(
      API_JSON_BODY_LIMIT_BYTES,
    );
  });

  it('keeps the global JSON parser limit bounded below one mebibyte', () => {
    expect(API_JSON_BODY_LIMIT_BYTES).toBe(768 * 1024);
    expect(API_JSON_BODY_LIMIT).toBe('786432b');
    expect(API_JSON_BODY_LIMIT_BYTES).toBeLessThan(1024 * 1024);
  });
});
