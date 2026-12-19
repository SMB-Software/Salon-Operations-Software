import { BadRequestException, ValidationPipe, type ValidationError } from '@nestjs/common';

/** 400 with field-level messages; rendered by AllExceptionsFilter as VALIDATION_FAILED. */
export class ValidationFailedException extends BadRequestException {
  constructor(readonly details: Record<string, string[]>) {
    super('Request validation failed');
  }
}

/** Flattens nested class-validator errors into `{ "address.city": ["..."] }`. */
export function flattenValidationErrors(
  errors: ValidationError[],
  parentPath = '',
): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const error of errors) {
    const path = parentPath ? `${parentPath}.${error.property}` : error.property;
    if (error.constraints) {
      result[path] = Object.values(error.constraints);
    }
    if (error.children?.length) {
      Object.assign(result, flattenValidationErrors(error.children, path));
    }
  }
  return result;
}

/**
 * Global validation: unknown properties are rejected (not silently dropped) so
 * clients learn about typos and cannot smuggle fields such as `tenantId`.
 */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    stopAtFirstError: false,
    exceptionFactory: (errors) => new ValidationFailedException(flattenValidationErrors(errors)),
  });
}
