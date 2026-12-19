import { SUPPORTED_LOCALES } from '@salon/shared';
import { z } from 'zod';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || undefined)
    .optional();

/** Mirrors the API's E.164 rule (`+94112345678`). */
export const phoneField = z
  .string()
  .trim()
  .regex(/^(\+[1-9]\d{6,14})?$/, 'Use international format, e.g. +94112345678');

export const businessStepSchema = z.object({
  name: z.string().trim().min(1, 'Enter the business name').max(150),
  legalName: optionalText(200),
  countryCode: z.string().length(2),
  currencyCode: z.string().length(3),
  timezone: z.string().min(1),
  defaultLocale: z.enum(SUPPORTED_LOCALES),
});
export type BusinessStepValues = z.infer<typeof businessStepSchema>;

export const branchStepSchema = z.object({
  name: z.string().trim().min(1, 'Enter the branch name').max(150),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{1,16}$/, 'Up to 16 letters, digits or dashes, e.g. COL1'),
  city: optionalText(100),
  phone: phoneField.transform((v) => v || undefined).optional(),
});
export type BranchStepValues = z.infer<typeof branchStepSchema>;

/** A branch code suggestion from its name: "Colombo 7" → "COLOMBO7". */
export function suggestBranchCode(name: string): string {
  return (
    name
      .normalize('NFKD')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 16) || 'MAIN'
  );
}

export const LOCALE_LABELS: Record<(typeof SUPPORTED_LOCALES)[number], string> = {
  'en-LK': 'English',
  'si-LK': 'සිංහල (Sinhala)',
  'ta-LK': 'தமிழ் (Tamil)',
};
