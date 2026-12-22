import { z } from 'zod';

const booleanFromString = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

/**
 * Every environment variable the API reads. The app refuses to start if any
 * value is missing or malformed. Document new variables in apps/api/.env.example
 * and docs/17-deployment-strategy.md.
 */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),

    /** Comma-separated list of browser origins allowed by CORS. */
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:3000')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      ),
    /** Set when running behind a load balancer / reverse proxy. */
    TRUST_PROXY: booleanFromString.default(false),

    /**
     * Runtime connection: the restricted `salon_app` role (no BYPASSRLS).
     * Through the Supabase pooler in hosted environments.
     */
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    /**
     * What to do when the runtime role can bypass row-level security
     * (superuser or BYPASSRLS): `enforce` refuses to start, `warn` logs an error.
     */
    DATABASE_ROLE_CHECK: z.enum(['enforce', 'warn', 'off']).optional(),
    /**
     * System connection: the `salon_system` role (BYPASSRLS, not a superuser).
     * Used only for cross-tenant work: sign-in, sessions, emailed tokens,
     * onboarding and platform administration (docs/05-multi-tenancy-design.md).
     */
    DATABASE_SYSTEM_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    DATABASE_SYSTEM_POOL_MAX: z.coerce.number().int().min(1).max(50).default(5),

    SWAGGER_ENABLED: booleanFromString.optional(),

    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'log', 'debug', 'verbose']).default('log'),
    LOG_FORMAT: z.enum(['json', 'pretty']).optional(),

    THROTTLE_TTL_MS: z.coerce.number().int().positive().default(60_000),
    THROTTLE_LIMIT: z.coerce.number().int().positive().default(300),
    /** Rate limiting on/off. Only e2e tests turn it off; production refuses false. */
    THROTTLE_ENABLED: booleanFromString.default(true),

    // --- Authentication (docs/08-authentication-authorization.md) -------------
    /** HS256 key for access tokens. At least 32 characters of randomness. */
    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    REFRESH_TOKEN_ABSOLUTE_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(90),
    /**
     * Seconds after a rotation during which the previous refresh token still
     * yields an access token (two tabs refreshing at once). After it, reuse
     * revokes the session.
     */
    REFRESH_REUSE_GRACE_SECONDS: z.coerce.number().int().min(0).max(60).default(10),
    /** `Secure` flag of the refresh cookie. Defaults to true in production. */
    AUTH_COOKIE_SECURE: booleanFromString.optional(),
    /** How long resolved sessions and permissions are cached per process (0 = off). */
    AUTH_CACHE_TTL_MS: z.coerce.number().int().min(0).max(60_000).default(10_000),
    /** Consecutive failed sign-ins before the progressive lockout starts. */
    AUTH_LOCKOUT_THRESHOLD: z.coerce.number().int().min(3).max(20).default(5),
    /** Allow self-service sign-up of new business owners. */
    SIGNUP_ENABLED: booleanFromString.default(true),
    /** Businesses one person may create (plan limits arrive in Phase 9). */
    MAX_TENANTS_PER_USER: z.coerce.number().int().min(1).max(100).default(5),

    // --- Email ---------------------------------------------------------------
    /** Base URL of the web app; emailed links point here. */
    WEB_APP_URL: z.url().default('http://localhost:3000'),
    /** console: log messages (development only). smtp: send. memory: keep in memory (tests). */
    MAIL_TRANSPORT: z.enum(['console', 'smtp', 'memory']).default('console'),
    MAIL_FROM: z.string().min(3).default('Salon Platform <no-reply@salon.localhost>'),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_SECURE: booleanFromString.default(false),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),

    // --- File storage (receipts; ADR-021) --------------------------------------
    /**
     * local: files on disk under STORAGE_LOCAL_DIR, served by the API through
     * signed links. supabase: a private Supabase Storage bucket. memory: tests.
     */
    STORAGE_DRIVER: z.enum(['local', 'supabase', 'memory']).default('local'),
    STORAGE_LOCAL_DIR: z.string().min(1).default('./storage'),
    /** How long a link to a stored file works (seconds). */
    STORAGE_LINK_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
    /** Key that signs local file links; derived from JWT_ACCESS_SECRET when unset. */
    STORAGE_SIGNING_SECRET: z.string().min(32).optional(),
    /** Public base URL of this API (local file links point here). */
    API_PUBLIC_URL: z.url().default('http://localhost:4000'),
    SUPABASE_URL: z.url().optional(),
    /** Server-side only; never sent to browsers. */
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional(),
    SUPABASE_STORAGE_BUCKET: z
      .string()
      .regex(/^[a-z0-9][a-z0-9._-]{1,62}$/)
      .default('salon-files'),

    // --- Background jobs (ADR-022) ---------------------------------------------
    /**
     * bullmq: Redis-backed queue; run `pnpm --filter @salon/api worker` beside the
     * API. local: an in-process queue (development without Redis; jobs waiting
     * in memory are lost on restart, the outbox and the message sweeps recover
     * them). manual: tests run jobs explicitly.
     */
    JOB_QUEUE_DRIVER: z.enum(['bullmq', 'local', 'manual']).default('local'),
    /** Redis for BullMQ, e.g. redis://localhost:6379 or rediss://…@host:6380. */
    REDIS_URL: z.url({ protocol: /^rediss?$/ }).optional(),
    /** Whether the API process also runs jobs. Defaults: false for bullmq, true otherwise. */
    JOBS_IN_API: booleanFromString.optional(),
    /** How often the outbox is scanned for events to relay (ms). */
    OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(100).max(60_000).default(1_000),

    // --- Client messages (notifications module; docs/14-localization.md) ------
    /** none: no SMS. console: log (development only). memory: tests. notifylk: Notify.lk gateway. */
    SMS_DRIVER: z.enum(['none', 'console', 'memory', 'notifylk']).default('console'),
    NOTIFYLK_USER_ID: z.string().min(1).optional(),
    NOTIFYLK_API_KEY: z.string().min(8).optional(),
    /** Approved sender id (mask), e.g. "NotifyDEMO" or the business name. */
    NOTIFYLK_SENDER_ID: z.string().min(1).max(11).optional(),
    /** Shared secret the SMS gateway sends in `x-webhook-secret` with replies and receipts. */
    SMS_WEBHOOK_SECRET: z.string().min(24).optional(),
    /** none | console | memory | cloud (WhatsApp Business Platform, Cloud API). */
    WHATSAPP_DRIVER: z.enum(['none', 'console', 'memory', 'cloud']).default('console'),
    WHATSAPP_PHONE_NUMBER_ID: z
      .string()
      .regex(/^\d{5,20}$/)
      .optional(),
    /** System-user access token of the WhatsApp Business account. Server only. */
    WHATSAPP_ACCESS_TOKEN: z.string().min(20).optional(),
    /** App secret: verifies X-Hub-Signature-256 on webhook calls. */
    WHATSAPP_APP_SECRET: z.string().min(16).optional(),
    /** Token Meta echoes when the webhook is registered. */
    WHATSAPP_VERIFY_TOKEN: z.string().min(16).optional(),
    WHATSAPP_API_VERSION: z
      .string()
      .regex(/^v\d+\.\d+$/)
      .default('v23.0'),
    /**
     * Email to clients uses MAIL_TRANSPORT. false turns the email channel off
     * for client messages (staff emails still go out).
     */
    CLIENT_EMAIL_ENABLED: booleanFromString.default(true),
    /** Signs unsubscribe links; derived from JWT_ACCESS_SECRET when unset. */
    MESSAGE_LINK_SECRET: z.string().min(32).optional(),

    // --- Online booking deposits (Phase 9; payment provider port) ------------
    /**
     * none: deposits can't be switched on. test: a pretend checkout page in the
     * web app (development and tests only). payhere: PayHere hosted checkout
     * (Sri Lanka); its notify URL is API_PUBLIC_URL/api/v1/webhooks/payments/payhere.
     */
    PAYMENT_GATEWAY_DRIVER: z.enum(['none', 'test', 'payhere']).default('none'),
    PAYHERE_MERCHANT_ID: z
      .string()
      .regex(/^\d{4,20}$/)
      .optional(),
    /** Server only: signs the checkout and verifies notifications. */
    PAYHERE_MERCHANT_SECRET: z.string().min(8).optional(),
    /** The sandbox (sandbox.payhere.lk) or live checkout. */
    PAYHERE_SANDBOX: booleanFromString.default(true),
    /** Signs the client's link to their online booking; derived from JWT_ACCESS_SECRET when unset. */
    BOOKING_LINK_SECRET: z.string().min(32).optional(),

    // --- Defaults for new tenants (pre-fill the onboarding form only) ---------
    PLATFORM_DEFAULT_COUNTRY: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .default('LK'),
    PLATFORM_DEFAULT_CURRENCY: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .default('LKR'),
    PLATFORM_DEFAULT_TIMEZONE: z.string().min(1).default('Asia/Colombo'),
    PLATFORM_DEFAULT_LOCALE: z.string().min(2).default('en-LK'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.MAIL_TRANSPORT !== 'smtp') {
      ctx.addIssue({
        code: 'custom',
        path: ['MAIL_TRANSPORT'],
        message: 'must be "smtp" in production (console and memory expose tokens)',
      });
    }
    if (env.NODE_ENV === 'production' && !env.THROTTLE_ENABLED) {
      ctx.addIssue({
        code: 'custom',
        path: ['THROTTLE_ENABLED'],
        message: 'must be true in production',
      });
    }
    if (env.MAIL_TRANSPORT === 'smtp' && !env.SMTP_HOST) {
      ctx.addIssue({ code: 'custom', path: ['SMTP_HOST'], message: 'is required for smtp' });
    }
    if (env.NODE_ENV === 'production' && env.STORAGE_DRIVER === 'memory') {
      ctx.addIssue({
        code: 'custom',
        path: ['STORAGE_DRIVER'],
        message: 'must be "local" or "supabase" in production (memory loses files)',
      });
    }
    if (
      env.STORAGE_DRIVER === 'supabase' &&
      (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['SUPABASE_URL'],
        message: 'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for supabase storage',
      });
    }
    if (env.JOB_QUEUE_DRIVER === 'bullmq' && !env.REDIS_URL) {
      ctx.addIssue({ code: 'custom', path: ['REDIS_URL'], message: 'is required for bullmq' });
    }
    if (env.NODE_ENV === 'production' && env.JOB_QUEUE_DRIVER !== 'bullmq') {
      ctx.addIssue({
        code: 'custom',
        path: ['JOB_QUEUE_DRIVER'],
        message: 'must be "bullmq" in production (other queues lose jobs on restart)',
      });
    }
    for (const key of ['SMS_DRIVER', 'WHATSAPP_DRIVER'] as const) {
      if (env.NODE_ENV === 'production' && (env[key] === 'console' || env[key] === 'memory')) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message:
            'console and memory are for development and tests (they log or keep personal data)',
        });
      }
    }
    if (env.NODE_ENV === 'production' && env.PAYMENT_GATEWAY_DRIVER === 'test') {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_GATEWAY_DRIVER'],
        message: 'test takes no money: use "payhere" or "none" in production',
      });
    }
    if (
      env.PAYMENT_GATEWAY_DRIVER === 'payhere' &&
      (!env.PAYHERE_MERCHANT_ID || !env.PAYHERE_MERCHANT_SECRET)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYHERE_MERCHANT_ID'],
        message: 'PAYHERE_MERCHANT_ID and PAYHERE_MERCHANT_SECRET are required for payhere',
      });
    }
    if (
      env.SMS_DRIVER === 'notifylk' &&
      (!env.NOTIFYLK_USER_ID || !env.NOTIFYLK_API_KEY || !env.NOTIFYLK_SENDER_ID)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['NOTIFYLK_USER_ID'],
        message:
          'NOTIFYLK_USER_ID, NOTIFYLK_API_KEY and NOTIFYLK_SENDER_ID are required for notifylk',
      });
    }
    if (
      env.WHATSAPP_DRIVER === 'cloud' &&
      (!env.WHATSAPP_PHONE_NUMBER_ID || !env.WHATSAPP_ACCESS_TOKEN || !env.WHATSAPP_APP_SECRET)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['WHATSAPP_PHONE_NUMBER_ID'],
        message:
          'WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ACCESS_TOKEN and WHATSAPP_APP_SECRET are required for cloud',
      });
    }
    if (env.REFRESH_TOKEN_TTL_DAYS > env.REFRESH_TOKEN_ABSOLUTE_TTL_DAYS) {
      ctx.addIssue({
        code: 'custom',
        path: ['REFRESH_TOKEN_TTL_DAYS'],
        message: 'must not exceed REFRESH_TOKEN_ABSOLUTE_TTL_DAYS',
      });
    }
  })
  .transform((env) => {
    const isProduction = env.NODE_ENV === 'production';
    return {
      ...env,
      // Secure defaults that depend on NODE_ENV.
      DATABASE_ROLE_CHECK: env.DATABASE_ROLE_CHECK ?? (isProduction ? 'enforce' : 'warn'),
      SWAGGER_ENABLED: env.SWAGGER_ENABLED ?? !isProduction,
      LOG_FORMAT: env.LOG_FORMAT ?? (isProduction ? 'json' : 'pretty'),
      AUTH_COOKIE_SECURE: env.AUTH_COOKIE_SECURE ?? isProduction,
      JOBS_IN_API: env.JOBS_IN_API ?? env.JOB_QUEUE_DRIVER !== 'bullmq',
    } as const;
  });

export type Env = z.output<typeof envSchema>;

/** Used by ConfigModule.forRoot({ validate }). Throws a readable error on bad config. */
export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return result.data;
}
