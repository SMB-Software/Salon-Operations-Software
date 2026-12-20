import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { ApiErrorCode, ApiErrorResponse } from '@salon/shared';
import type { Request, Response } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { isExclusionViolation } from '../errors/database-errors.js';
import { RequestContext } from '../context/request-context.js';
import { ReasonedException } from '../errors/reasoned.exception.js';
import { ValidationFailedException } from '../validation/validation.js';

const STATUS_TO_CODE: Partial<Record<number, ApiErrorCode>> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'UNPROCESSABLE',
  429: 'RATE_LIMITED',
  503: 'SERVICE_UNAVAILABLE',
};

interface MappedError {
  status: number;
  code: ApiErrorCode;
  message: string;
  details?: Record<string, string[]>;
}

/**
 * Renders every error in the standard envelope (docs/11-api-standards.md).
 * Unexpected errors are logged with their stack and returned as a generic 500,
 * so internals (SQL, stack traces, other tenants' identifiers) never leak.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    const mapped = this.map(exception);
    const requestId =
      RequestContext.requestId() ?? String(response.getHeader('x-request-id') ?? '');

    if (mapped.status >= 500) {
      this.logger.error(
        {
          requestId,
          path: request.originalUrl.split('?')[0],
          message: (exception as Error)?.message,
        },
        (exception as Error)?.stack,
      );
    }

    const body: ApiErrorResponse = {
      error: {
        code: mapped.code,
        message: mapped.message,
        ...(mapped.details ? { details: mapped.details } : {}),
        requestId,
        timestamp: new Date().toISOString(),
        path: request.originalUrl.split('?')[0] ?? request.originalUrl,
      },
    };
    response.status(mapped.status).json(body);
  }

  private map(exception: unknown): MappedError {
    if (exception instanceof ValidationFailedException) {
      return {
        status: HttpStatus.BAD_REQUEST,
        code: 'VALIDATION_FAILED',
        message: exception.message,
        details: exception.details,
      };
    }
    if (exception instanceof ReasonedException) {
      const status = exception.getStatus();
      return {
        status,
        code: STATUS_TO_CODE[status] ?? 'BAD_REQUEST',
        message: exception.message,
        details: { _reason: [exception.reason] },
      };
    }
    if (exception instanceof ThrottlerException) {
      return { status: 429, code: 'RATE_LIMITED', message: 'Too many requests' };
    }
    if (exception instanceof ServiceUnavailableException) {
      return {
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Service unavailable',
        details: this.healthDetails(exception),
      };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      return {
        status,
        code: STATUS_TO_CODE[status] ?? (status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST'),
        message: status >= 500 ? 'Internal server error' : exception.message,
      };
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      return this.mapPrismaError(exception);
    }
    return { status: 500, code: 'INTERNAL_ERROR', message: 'Internal server error' };
  }

  /**
   * Terminus readiness failures carry `{ error: { database: { status: 'down' } } }`.
   * Report which dependency is down (names and statuses only, never raw errors).
   */
  private healthDetails(
    exception: ServiceUnavailableException,
  ): Record<string, string[]> | undefined {
    const body = exception.getResponse() as { error?: Record<string, { status?: unknown }> };
    if (!body || typeof body !== 'object' || !body.error) return undefined;
    const entries = Object.entries(body.error).map(([name, value]): [string, string[]] => [
      name,
      [String(value?.status ?? 'down')],
    ]);
    return entries.length ? Object.fromEntries(entries) : undefined;
  }

  /** Known database errors that are the client's fault become 4xx. */
  private mapPrismaError(error: Prisma.PrismaClientKnownRequestError): MappedError {
    switch (error.code) {
      case 'P2002':
        return {
          status: 409,
          code: 'CONFLICT',
          message: 'A record with these values already exists',
        };
      case 'P2003':
        return {
          status: 409,
          code: 'CONFLICT',
          message: 'Related record is missing or still in use',
        };
      case 'P2025':
        return { status: 404, code: 'NOT_FOUND', message: 'Record not found' };
      default:
        // Services translate the exclusion constraints they rely on (double
        // booking) into specific reasons; this is the safety net.
        if (isExclusionViolation(error)) {
          return {
            status: 409,
            code: 'CONFLICT',
            message: 'This time overlaps another booking',
          };
        }
        return { status: 500, code: 'INTERNAL_ERROR', message: 'Internal server error' };
    }
  }
}
