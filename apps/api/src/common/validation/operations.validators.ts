import { isLocalDate, MINUTES_PER_DAY } from '@salon/shared';
import { ValidateBy, type ValidationOptions } from 'class-validator';

/**
 * Validators for the wall-clock and money values of Phase 2 DTOs
 * (docs/11-api-standards.md): local dates are `YYYY-MM-DD` strings, times of
 * day are whole minutes after local midnight, money is a decimal string.
 */

/** A real calendar date as `YYYY-MM-DD` (no time, no timezone). */
export const IsLocalDate = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isLocalDate',
      validator: {
        validate: (value: unknown) => isLocalDate(value),
        defaultMessage: () => '$property must be a date in YYYY-MM-DD format',
      },
    },
    options,
  );

/** Minutes after local midnight, 0–1440, in steps of `step` minutes. */
export const IsMinuteOfDay = (step = 5, options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isMinuteOfDay',
      validator: {
        validate: (value: unknown) =>
          Number.isInteger(value) &&
          (value as number) >= 0 &&
          (value as number) <= MINUTES_PER_DAY &&
          (value as number) % step === 0,
        defaultMessage: () =>
          `$property must be minutes after midnight (0–1440) in steps of ${step}`,
      },
    },
    options,
  );

/** A non-negative amount with at most 2 decimals, as a string ("2500", "2500.50"). */
export const IsMoney = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isMoney',
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' && /^\d{1,12}(\.\d{1,2})?$/.test(value),
        defaultMessage: () =>
          '$property must be an amount with at most 2 decimals, as a string (e.g. "2500.00")',
      },
    },
    options,
  );

/** Local date string → Date at UTC midnight, the value Prisma stores in a DATE column. */
export const dateColumn = (date: string): Date => new Date(`${date}T00:00:00.000Z`);

/** DATE column → `YYYY-MM-DD`. */
export const fromDateColumn = (date: Date): string => date.toISOString().slice(0, 10);
