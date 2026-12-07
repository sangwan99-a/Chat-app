import type { NextFunction, Request, Response } from 'express';

/** Prevent browsers and shared intermediaries from retaining API responses. */
export function privateNoStore(_request: Request, response: Response, next: NextFunction): void {
  response.setHeader('Cache-Control', 'private, no-store, max-age=0');
  response.setHeader('Pragma', 'no-cache');
  response.setHeader('Expires', '0');
  next();
}
