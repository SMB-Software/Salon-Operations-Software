'use client';

import { useForgotPassword, useSignUp } from '../api/use-auth';
import { EmailRequestForm } from './email-request-form';

export function SignUpForm() {
  return <EmailRequestForm mutation={useSignUp()} submitLabel="Email me a sign-up link" />;
}

export function ForgotPasswordForm() {
  return <EmailRequestForm mutation={useForgotPassword()} submitLabel="Email me a reset link" />;
}
