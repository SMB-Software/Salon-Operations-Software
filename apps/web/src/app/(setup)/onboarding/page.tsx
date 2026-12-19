import type { Metadata } from 'next';
import { Card, CardContent } from '@/components/ui/card';
import { AuthHeading } from '@/features/auth/components/auth-heading';
import { OnboardingWizard } from '@/features/tenants/components/onboarding-wizard';

// Gated by SessionGuard in the group layout: the session lives in browser memory
// only (docs/08), so this segment never renders during prerendering and can't be
// validated for instant navigation. Navigations within the app stay client-side.
export const instant = false;

export const metadata: Metadata = { title: 'Set up your business' };

export default function OnboardingPage() {
  return (
    <div className="space-y-8">
      <AuthHeading
        title="Set up your business"
        description="A couple of details and you're ready to invite your team."
      />
      <Card>
        <CardContent className="pt-6">
          <OnboardingWizard />
        </CardContent>
      </Card>
    </div>
  );
}
