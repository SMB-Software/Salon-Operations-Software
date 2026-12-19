import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError } from './api-client';

/**
 * Maps an API VALIDATION_FAILED response onto form fields (docs/09 Forms).
 * Field paths from the API use dots (`branch.code`), as react-hook-form does.
 * Returns the message to show for anything that isn't a known field error.
 */
export function applyServerErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
): string | null {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.';
  if (error.code === 'VALIDATION_FAILED' && error.details) {
    let matched = false;
    for (const [field, messages] of Object.entries(error.details)) {
      if ((fields as readonly string[]).includes(field) && messages[0]) {
        setError(field as Path<T>, { type: 'server', message: messages[0] });
        matched = true;
      }
    }
    if (matched) return null;
  }
  return errorMessage(error);
}

/** A user-facing message for an API error, with the reference for support. */
export function errorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.';
  if (error.status >= 500 && error.requestId) {
    return `${error.message} (reference ${error.requestId})`;
  }
  return error.message;
}
