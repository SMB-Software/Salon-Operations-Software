// Defaults for e2e runs. A real database is optional: set
//   TEST_DATABASE_URL            salon_app role (runtime, RLS applies)
//   TEST_SYSTEM_DATABASE_URL     salon_system role (sign-in, onboarding, platform)
//   TEST_MIGRATION_DATABASE_URL  owner role (fixtures and clean-up only)
// to also run the database, tenant-isolation and auth/onboarding suites.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://salon_app:unused@127.0.0.1:1/unreachable';
process.env.DATABASE_SYSTEM_URL =
  process.env.TEST_SYSTEM_DATABASE_URL ??
  'postgresql://salon_system:unused@127.0.0.1:1/unreachable';
process.env.DATABASE_ROLE_CHECK =
  process.env.TEST_DATABASE_URL && process.env.TEST_SYSTEM_DATABASE_URL ? 'enforce' : 'off';
process.env.SWAGGER_ENABLED = 'true';
process.env.LOG_LEVEL = 'error';

// Auth: fixed test secret, in-memory mail, no caching (tests change access
// and expect the next request to see it), plain cookie name over HTTP.
process.env.JWT_ACCESS_SECRET = 'e2e-test-secret-that-is-at-least-32-characters-long';
process.env.MAIL_TRANSPORT = 'memory';
process.env.AUTH_CACHE_TTL_MS = '0';
process.env.AUTH_COOKIE_SECURE = 'false';
// Short reuse grace so the auth suite can wait it out.
process.env.REFRESH_REUSE_GRACE_SECONDS = '1';
process.env.WEB_APP_URL = 'http://localhost:3000';
process.env.CORS_ORIGINS = 'http://localhost:3000';
// Suites sign in many times from one address; throttling has its own test.
process.env.THROTTLE_ENABLED = 'false';
// Receipts live in memory; nothing is written to disk.
process.env.STORAGE_DRIVER = 'memory';
// Phase 8: jobs run only when a test drains the queue; messages go to
// in-memory providers the suites can read; webhooks use fixed secrets.
process.env.JOB_QUEUE_DRIVER = 'manual';
process.env.SMS_DRIVER = 'memory';
process.env.WHATSAPP_DRIVER = 'memory';
process.env.CLIENT_EMAIL_ENABLED = 'true';
process.env.WHATSAPP_APP_SECRET = 'e2e-whatsapp-app-secret';
process.env.WHATSAPP_VERIFY_TOKEN = 'e2e-whatsapp-verify-token';
process.env.SMS_WEBHOOK_SECRET = 'e2e-sms-webhook-secret-long-enough';
process.env.MESSAGE_LINK_SECRET = 'e2e-message-link-secret-that-is-long-enough';
// Phase 9: deposits go through the test gateway (a pretend checkout); the
// client's booking links use a fixed key.
process.env.PAYMENT_GATEWAY_DRIVER = 'test';
process.env.BOOKING_LINK_SECRET = 'e2e-booking-link-secret-that-is-long-enough';
