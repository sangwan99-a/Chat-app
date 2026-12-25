import type { NextFunction, Request, Response } from 'express';

/** Prevent browsers and shared intermediaries from retaining API responses. */
export function privateNoStore(_request: Request, response: Response, next: NextFunction): void {
  response.setHeader('Cache-Control', 'private, no-store, max-age=0');
  response.setHeader('Pragma', 'no-cache');
  response.setHeader('Expires', '0');

  // Defense-in-depth headers for API responses. HSTS is configured at the
  // HTTPS ingress because TLS is terminated outside this Node process.
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
}
