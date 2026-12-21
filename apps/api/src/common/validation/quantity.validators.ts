import { isNonNegativeQuantity, isPositiveQuantity, isSignedQuantity } from '@salon/shared';
import { ValidateBy, type ValidationOptions } from 'class-validator';

/**
 * Stock quantity validators (Phase 6): quantities are decimal strings with up
 * to 3 decimals, so products can be counted in pieces or measured in ml or g.
 */

/** A quantity above zero ("1", "0.5", "250.125"). */
export const IsPositiveQuantity = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isPositiveQuantity',
      validator: {
        validate: (value: unknown) => isPositiveQuantity(value),
        defaultMessage: () =>
          '$property must be a quantity above zero with up to 3 decimals, as a string ("2", "0.5")',
      },
    },
    options,
  );

/** A quantity that may be zero or negative (a count, a balance). */
export const IsQuantity = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isQuantity',
      validator: {
        validate: (value: unknown) => isSignedQuantity(value),
        defaultMessage: () =>
          '$property must be a quantity with up to 3 decimals, as a string ("12", "-1.5")',
      },
    },
    options,
  );

/** A quantity of zero or more ("0", "12.5"): reorder levels, counted stock. */
export const IsNonNegativeQuantity = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    {
      name: 'isNonNegativeQuantity',
      validator: {
        validate: (value: unknown) => isNonNegativeQuantity(value),
        defaultMessage: () =>
          '$property must be a quantity of zero or more with up to 3 decimals, as a string ("0", "12.5")',
      },
    },
    options,
  );
