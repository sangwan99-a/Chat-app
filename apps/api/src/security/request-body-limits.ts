// The JSON parser must accept the largest valid MLS KeyPackage batch,
// while remaining bounded for all ordinary API request bodies.
export const MAX_MLS_KEY_PACKAGE_COUNT = 20;
export const MAX_MLS_KEY_PACKAGE_BASE64_LENGTH = 32_768;
export const API_JSON_BODY_LIMIT_BYTES = 768 * 1024;
export const API_JSON_BODY_LIMIT = `${API_JSON_BODY_LIMIT_BYTES}b`;
