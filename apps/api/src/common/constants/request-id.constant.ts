import { randomUUID } from 'node:crypto';
import type { Request } from 'express';

export const REQUEST_ID_HEADER = 'x-request-id';

export interface RequestWithId extends Request {
  requestId?: string;
}

export function generateRequestId(): string {
  return `req_${randomUUID()}`;
}

export function sanitizeRequestId(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 128) {
    return null;
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function getRequestId(req: RequestWithId): string {
  if (req.requestId) {
    return req.requestId;
  }
  const fromHeader = sanitizeRequestId(req.headers[REQUEST_ID_HEADER]);
  const resolved = fromHeader ?? generateRequestId();
  req.requestId = resolved;
  return resolved;
}
