/**
 * Every HTTP route declares who may call it, and only with permissions that
 * exist in the catalog. PermissionsGuard already denies unannotated routes at
 * runtime; this test catches them before they ship. No database needed.
 */
import { PATH_METADATA } from '@nestjs/common/constants.js';
import { DiscoveryModule, DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PERMISSION_CATALOG } from '@salon/shared';
import { AppModule } from '../src/app.module.js';
import { AUTHENTICATED_ONLY_KEY } from '../src/modules/auth/decorators/authenticated.decorator.js';
import { IS_PUBLIC_KEY } from '../src/modules/auth/decorators/public.decorator.js';
import {
  ANY_PERMISSION_KEY,
  REQUIRED_PERMISSIONS_KEY,
} from '../src/modules/auth/decorators/require-permissions.decorator.js';

interface RouteRule {
  route: string;
  isPublic: boolean;
  authenticated: boolean;
  permissions: string[] | undefined;
}

describe('route access declarations', () => {
  let rules: RouteRule[];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, DiscoveryModule],
    }).compile();
    const discovery = moduleRef.get(DiscoveryService);
    const scanner = moduleRef.get(MetadataScanner);
    const reflector = moduleRef.get(Reflector);

    rules = [];
    for (const wrapper of discovery.getControllers()) {
      const { instance, metatype } = wrapper;
      if (!instance || !metatype) continue;
      const prototype = Object.getPrototypeOf(instance) as object;
      for (const name of scanner.getAllMethodNames(prototype)) {
        const handler = (prototype as Record<string, unknown>)[name] as () => unknown;
        if (Reflect.getMetadata(PATH_METADATA, handler) === undefined) continue;
        const targets = [handler, metatype];
        rules.push({
          route: `${metatype.name}.${name}`,
          isPublic: Boolean(reflector.getAllAndOverride(IS_PUBLIC_KEY, targets)),
          authenticated: Boolean(reflector.getAllAndOverride(AUTHENTICATED_ONLY_KEY, targets)),
          permissions:
            reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS_KEY, targets) ??
            reflector.getAllAndOverride<string[]>(ANY_PERMISSION_KEY, targets),
        });
      }
    }
    await moduleRef.close();
  });

  it('finds the Phase 1 and Phase 2 routes', () => {
    expect(rules.length).toBeGreaterThan(100);
  });

  it('gives every route exactly one access rule', () => {
    const offenders = rules
      .filter(
        (r) =>
          [r.isPublic, r.authenticated, r.permissions !== undefined].filter(Boolean).length !== 1,
      )
      .map((r) => r.route);
    expect(offenders).toEqual([]);
  });

  it('uses only catalog permissions, never an empty list', () => {
    const known = new Set<string>(PERMISSION_CATALOG.map((p) => p.key));
    const offenders = rules
      .filter(
        (r) => r.permissions && (!r.permissions.length || r.permissions.some((k) => !known.has(k))),
      )
      .map((r) => `${r.route}: ${r.permissions?.join(', ')}`);
    expect(offenders).toEqual([]);
  });

  it('keeps the public surface small and deliberate', () => {
    expect(
      rules
        .filter((r) => r.isPublic)
        .map((r) => r.route)
        .sort(),
    ).toEqual(
      [
        'AuthController.acceptInvite',
        'AuthController.completeSignUp',
        'AuthController.forgotPassword',
        'AuthController.previewInvite',
        'AuthController.refresh',
        'AuthController.resetPassword',
        'AuthController.signIn',
        'AuthController.signOut',
        'AuthController.signUp',
        'AuthController.verifyEmail',
        // Stored files behind a signed, short-lived token (ADR-021).
        'FilesController.open',
        'HealthController.live',
        'HealthController.ready',
        // Provider webhooks (signed or shared-secret) and the signed
        // unsubscribe link of marketing emails (Phase 8).
        'MessagingPublicController.sms',
        'MessagingPublicController.unsubscribe',
        'MessagingPublicController.verify',
        'MessagingPublicController.whatsapp',
        // The public booking page and the client's signed booking link, the
        // payment provider's signed notices (Phase 9).
        'PaymentWebhooksController.notice',
        'PublicBookingController.availability',
        'PublicBookingController.book',
        'PublicBookingController.cancel',
        'PublicBookingController.open',
        'PublicBookingController.profile',
        'PublicBookingController.services',
        'PublicWaitlistController.join',
      ].sort(),
    );
  });
});
