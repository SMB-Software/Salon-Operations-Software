import { describe, expect, it } from 'vitest';
import { sampleMe } from '@/test/render';
import { afterSignIn, safeNext, setupRoute } from './session-routing';

describe('session routing', () => {
  it('sends users without a business to onboarding or the picker', () => {
    expect(setupRoute({ ...sampleMe, activeTenant: null, tenants: [] })).toBe('/onboarding');
    expect(setupRoute({ ...sampleMe, activeTenant: null })).toBe('/select-business');
    expect(setupRoute(sampleMe)).toBeNull();
  });

  it('only follows same-site ?next= paths', () => {
    expect(safeNext('/settings/team')).toBe('/settings/team');
    expect(safeNext('https://evil.example')).toBeNull();
    expect(safeNext('//evil.example')).toBeNull();
    expect(safeNext('/\\evil.example')).toBeNull();
    expect(safeNext(null)).toBeNull();
  });

  it('prefers setup over ?next= after sign-in', () => {
    expect(afterSignIn(sampleMe, '/settings')).toBe('/settings');
    expect(afterSignIn(sampleMe)).toBe('/dashboard');
    expect(afterSignIn({ ...sampleMe, activeTenant: null, tenants: [] }, '/settings')).toBe(
      '/onboarding',
    );
  });
});
