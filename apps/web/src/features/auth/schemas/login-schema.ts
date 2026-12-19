import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@salon/shared';
import { z } from 'zod';

export const emailField = z.email('Enter a valid email address').trim().toLowerCase();

/** Fast feedback only: the API also rejects common and email-based passwords. */
export const newPasswordField = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters`);

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, 'Enter your password'),
});
export type LoginValues = z.infer<typeof loginSchema>;

export const emailSchema = z.object({ email: emailField });
export type EmailValues = z.infer<typeof emailSchema>;

export const completeSignUpSchema = z.object({
  fullName: z.string().trim().min(1, 'Enter your name').max(150),
  password: newPasswordField,
});
export type CompleteSignUpValues = z.infer<typeof completeSignUpSchema>;

export const resetPasswordSchema = z
  .object({ password: newPasswordField, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    path: ['confirm'],
    message: 'The passwords don’t match',
  });
export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: newPasswordField,
    confirm: z.string(),
  })
  .refine((v) => v.newPassword === v.confirm, {
    path: ['confirm'],
    message: 'The passwords don’t match',
  });
export type ChangePasswordValues = z.infer<typeof changePasswordSchema>;
