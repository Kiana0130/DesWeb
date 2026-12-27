import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';

import {
  REQUEST_ID_HEADER,
  generateRequestId,
  sanitizeRequestId,
  type RequestWithId,
} from '../constants/request-id.constant.js';

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: RequestWithId, res: Response, next: NextFunction): void {
    const incoming = sanitizeRequestId(req.headers[REQUEST_ID_HEADER]);
    const requestId = incoming ?? generateRequestId();
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    next();
  }
}
