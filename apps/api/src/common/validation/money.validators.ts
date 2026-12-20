import { isMoney, isRate } from '@salon/shared';
import { ValidateBy, type ValidationOptions } from 'class-validator';

/**
 * Money and rate validators for DTOs (docs/11-api-standards.md): amounts and
 * percentages are decimal strings. Phases 3 and 4 declare their own copies;
 * new modules use these.
 */

/** A percentage 0–100 with up to 4 decimals, as a string ("10", "12.5"). */
export const IsRate = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isRate',
      validator: {
        validate: (value: unknown) => isRate(value),
        defaultMessage: () => '$property must be a percentage from 0 to 100, as a string ("10")',
      },
    },
    options,
  );

/** A positive amount ("0.01" or more), at most 2 decimals. */
export const IsPositiveMoney = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isPositiveMoney',
      validator: {
        validate: (value: unknown) => isMoney(value) && Number(value) > 0,
        defaultMessage: () => '$property must be an amount above zero, as a string ("2500.00")',
      },
    },
    options,
  );
