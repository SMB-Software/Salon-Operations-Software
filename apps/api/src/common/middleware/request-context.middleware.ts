import { randomUUID } from 'node:crypto';
import { Injectable, Logger, type NestMiddleware } from '@nestjs/common';
import { REQUEST_ID_HEADER } from '@salon/shared';
import type { NextFunction, Request, Response } from 'express';
import { RequestContext, type RequestContextStore } from '../context/request-context.js';

/** Accept a caller-supplied id only if it looks like an id (no log injection). */
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{8,128}$/;

/**
 * Opens the per-request context, assigns a correlation id (echoed in the
 * `x-request-id` response header and in every error body) and writes one
 * structured access-log line when the response finishes.
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');

  use(req: Request, res: Response, next: NextFunction): void {
    const incoming = req.header(REQUEST_ID_HEADER);
    const requestId = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.setHeader(REQUEST_ID_HEADER, requestId);
    // Keep a reference: the finish event may fire outside the async context.
    const store: RequestContextStore = {
      requestId,
      // req.ip honours TRUST_PROXY (set behind a load balancer).
      ip: req.ip,
      userAgent: req.header('user-agent')?.slice(0, 255),
    };

    const startedAt = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
      const entry = {
        requestId,
        method: req.method,
        path: req.originalUrl.split('?')[0],
        statusCode: res.statusCode,
        durationMs: Math.round(durationMs * 10) / 10,
        tenantId: store.principal?.tenantId ?? undefined,
      };
      if (res.statusCode >= 500) this.logger.error(entry);
      else if (res.statusCode >= 400) this.logger.warn(entry);
      else this.logger.log(entry);
    });

    RequestContext.run(store, next);
  }
}
