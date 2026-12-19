import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * An HTTP error with a stable machine-readable reason, rendered as
 * `details._reason: ["LAST_OWNER"]` (docs/11-api-standards.md) so the UI can
 * react without parsing the English message.
 */
export class ReasonedException extends HttpException {
  constructor(
    status: HttpStatus,
    message: string,
    readonly reason: string,
  ) {
    super(message, status);
  }
}

/** 422: valid request that breaks a business rule. */
export const businessRule = (reason: string, message: string) =>
  new ReasonedException(HttpStatus.UNPROCESSABLE_ENTITY, message, reason);

/** 409: conflicts with the current state of a resource. */
export const conflict = (reason: string, message: string) =>
  new ReasonedException(HttpStatus.CONFLICT, message, reason);
