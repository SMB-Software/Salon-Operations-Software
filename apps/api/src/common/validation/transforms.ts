import type { TransformFnParams } from 'class-transformer';

/**
 * class-transformer helpers for DTO fields. Strings are trimmed; optional
 * text fields turn "" into null so clearing a field in a form clears it.
 * Non-strings pass through untouched for the validators to reject.
 */
export const trim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() : value;

export const trimToNull = ({ value }: TransformFnParams): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

export const lowerTrim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export const upperTrim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

export const upperTrimToNull = ({ value }: TransformFnParams): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim().toUpperCase();
  return trimmed === '' ? null : trimmed;
};

/** E.164: "+" then 7–15 digits, no leading zero (docs/14-localization.md). */
export const E164_PATTERN = /^\+[1-9]\d{6,14}$/;
export const E164_MESSAGE = 'phone must be in international format, e.g. +94771234567';

/** Query-string booleans: "true" → true, "false" → false; anything else is left to the validator. */
export const queryBoolean = ({ value }: TransformFnParams): unknown =>
  value === 'true' ? true : value === 'false' ? false : value;
