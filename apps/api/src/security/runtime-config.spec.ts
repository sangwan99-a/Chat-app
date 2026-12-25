import { loadRuntimeConfig } from './runtime-config';

const baseEnv = {
  NODE_ENV: 'development',
  JWT_ACCESS_SECRET: 'a'.repeat(48),
} as NodeJS.ProcessEnv;

describe('loadRuntimeConfig', () => {
  it('provides explicit localhost origins for local development', () => {
    expect(loadRuntimeConfig(baseEnv)).toEqual({
      port: 3000,
      corsOrigins: ['http://localhost:5173', 'http://localhost:3000'],
    });
  });

  it('rejects duplicate origins after URL normalization', () => {
    expect(() => loadRuntimeConfig({
      ...baseEnv,
      CORS_ORIGINS: 'https://chat.example,https://chat.example/',
    })).toThrow('duplicate origins');
  });

  it('rejects a missing, short, or example access-token secret', () => {
    for (const secret of [undefined, 'short', 'replace-with-a-random-secret-at-least-32-characters']) {
      expect(() => loadRuntimeConfig({ ...baseEnv, JWT_ACCESS_SECRET: secret }))
        .toThrow('JWT_ACCESS_SECRET');
    }
  });

  it('rejects local-only signing secrets in production', () => {
    expect(() => loadRuntimeConfig({
      ...baseEnv, NODE_ENV: 'production',
      JWT_ACCESS_SECRET: 'local-only-access-secret-change-before-deploy-123456789',
      CORS_ORIGINS: 'https://chat.example',
    })).toThrow('JWT_ACCESS_SECRET');
  });

  it('requires explicitly configured HTTPS origins in production', () => {
    expect(() => loadRuntimeConfig({ ...baseEnv, NODE_ENV: 'production' }))
      .toThrow('CORS_ORIGINS');
    expect(() => loadRuntimeConfig({
      ...baseEnv, NODE_ENV: 'production', CORS_ORIGINS: 'http://chat.example',
    })).toThrow('HTTPS');
    expect(loadRuntimeConfig({
      ...baseEnv, NODE_ENV: 'production', CORS_ORIGINS: 'https://chat.example',
    }).corsOrigins).toEqual(['https://chat.example']);
  });

  it('rejects wildcard, malformed, credentialed, or path-based CORS entries', () => {
    for (const origin of ['*', 'not-a-url', 'https://user:pass@chat.example', 'https://chat.example/app']) {
      expect(() => loadRuntimeConfig({ ...baseEnv, CORS_ORIGINS: origin })).toThrow();
    }
  });

  it('validates the listening port', () => {
    expect(loadRuntimeConfig({ ...baseEnv, API_PORT: '8080' }).port).toBe(8080);
    for (const port of ['0', '65536', '3.14', 'abc']) {
      expect(() => loadRuntimeConfig({ ...baseEnv, API_PORT: port })).toThrow('API_PORT');
    }
  });
});
