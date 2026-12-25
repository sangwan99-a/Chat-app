export interface RuntimeConfig {
  port: number;
  corsOrigins: string[];
}

/** Validate security-sensitive settings before opening the HTTP listener. */
export function loadRuntimeConfig(env: NodeJS.ProcessEnv): RuntimeConfig {
  const secret = env.JWT_ACCESS_SECRET;
  if (!secret || secret.length < 32 || secret.includes('replace-with') ||
    (env.NODE_ENV === 'production' && secret.includes('local-only'))) {
    throw new Error('Set JWT_ACCESS_SECRET to a unique random value of at least 32 characters.');
  }

  const production = env.NODE_ENV === 'production';
  const rawOrigins = env.CORS_ORIGINS ??
    (production ? '' : 'http://localhost:5173,http://localhost:3000');
  const corsOrigins = rawOrigins.split(',').map((origin) => origin.trim()).filter(Boolean);
  if (corsOrigins.length === 0 || corsOrigins.includes('*')) {
    throw new Error('CORS_ORIGINS must contain explicit trusted origins; wildcard origins are not allowed.');
  }

  const normalizedOrigins = corsOrigins.map((origin) => {
    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      throw new Error(`CORS_ORIGINS contains an invalid URL: ${origin}`);
    }
    if (!['http:', 'https:'].includes(parsed.protocol) ||
      parsed.username || parsed.password || parsed.pathname !== '/' ||
      parsed.search || parsed.hash) {
      throw new Error(`CORS_ORIGINS must contain only HTTP(S) origins: ${origin}`);
    }
    if (production && parsed.protocol !== 'https:') {
      throw new Error('Production CORS_ORIGINS must use HTTPS origins.');
    }
    return parsed.origin;
  });
  if (new Set(normalizedOrigins).size !== normalizedOrigins.length) {
    throw new Error('CORS_ORIGINS contains duplicate origins.');
  }

  const rawPort = env.API_PORT ?? '3000';
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('API_PORT must be an integer between 1 and 65535.');
  }

  return { port, corsOrigins: normalizedOrigins };
}
