import { validateEnv } from './env.schema.js';

const base = {
  DATABASE_URL: 'postgresql://salon_app:pw@localhost:5432/salon',
  DATABASE_SYSTEM_URL: 'postgresql://salon_system:pw@localhost:5432/salon',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
};
const production = {
  ...base,
  NODE_ENV: 'production',
  MAIL_TRANSPORT: 'smtp',
  SMTP_HOST: 'smtp.example.com',
  JOB_QUEUE_DRIVER: 'bullmq',
  REDIS_URL: 'redis://localhost:6379',
  SMS_DRIVER: 'none',
  WHATSAPP_DRIVER: 'none',
};

describe('validateEnv', () => {
  it('applies development defaults', () => {
    const env = validateEnv(base);
    expect(env.PORT).toBe(4000);
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:3000']);
    expect(env.SWAGGER_ENABLED).toBe(true);
    expect(env.LOG_FORMAT).toBe('pretty');
    expect(env.DATABASE_ROLE_CHECK).toBe('warn');
    expect(env.AUTH_COOKIE_SECURE).toBe(false);
    expect(env.JWT_ACCESS_TTL_SECONDS).toBe(900);
    expect(env.MAIL_TRANSPORT).toBe('console');
    expect(env.PLATFORM_DEFAULT_TIMEZONE).toBe('Asia/Colombo');
  });

  it('applies secure production defaults', () => {
    const env = validateEnv(production);
    expect(env.SWAGGER_ENABLED).toBe(false);
    expect(env.LOG_FORMAT).toBe('json');
    expect(env.DATABASE_ROLE_CHECK).toBe('enforce');
    expect(env.AUTH_COOKIE_SECURE).toBe(true);
  });

  it('parses comma-separated CORS origins', () => {
    const env = validateEnv({ ...base, CORS_ORIGINS: 'https://a.example, https://b.example' });
    expect(env.CORS_ORIGINS).toEqual(['https://a.example', 'https://b.example']);
  });

  it('rejects a missing or non-postgres DATABASE_URL', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
    expect(() => validateEnv({ ...base, DATABASE_URL: 'mysql://x@y/z' })).toThrow(/DATABASE_URL/);
  });

  it('requires the system database URL', () => {
    const { DATABASE_SYSTEM_URL: _omit, ...rest } = base;
    expect(() => validateEnv(rest)).toThrow(/DATABASE_SYSTEM_URL/);
  });

  it('rejects malformed booleans instead of guessing', () => {
    expect(() => validateEnv({ ...base, SWAGGER_ENABLED: 'yes' })).toThrow(/SWAGGER_ENABLED/);
  });

  it('rejects a short JWT secret', () => {
    expect(() => validateEnv({ ...base, JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('refuses mail transports that expose tokens in production', () => {
    expect(() => validateEnv({ ...production, MAIL_TRANSPORT: 'console' })).toThrow(
      /MAIL_TRANSPORT/,
    );
    expect(() => validateEnv({ ...production, SMTP_HOST: undefined })).toThrow(/SMTP_HOST/);
  });

  it('keeps the sliding refresh lifetime within the absolute one', () => {
    expect(() =>
      validateEnv({
        ...base,
        REFRESH_TOKEN_TTL_DAYS: '60',
        REFRESH_TOKEN_ABSOLUTE_TTL_DAYS: '30',
      }),
    ).toThrow(/REFRESH_TOKEN_TTL_DAYS/);
  });

  it('refuses in-memory file storage in production and needs Supabase keys for supabase', () => {
    expect(() => validateEnv({ ...production, STORAGE_DRIVER: 'memory' })).toThrow(
      /STORAGE_DRIVER/,
    );
    expect(() => validateEnv({ ...base, STORAGE_DRIVER: 'supabase' })).toThrow(/SUPABASE_URL/);
    expect(validateEnv(base).STORAGE_DRIVER).toBe('local');
  });

  describe('Phase 8: jobs and messaging', () => {
    it('runs jobs in the API process unless they go to Redis', () => {
      expect(validateEnv(base).JOBS_IN_API).toBe(true);
      expect(
        validateEnv({ ...base, JOB_QUEUE_DRIVER: 'bullmq', REDIS_URL: 'redis://localhost:6379' })
          .JOBS_IN_API,
      ).toBe(false);
    });

    it('needs Redis for bullmq, and bullmq in production', () => {
      expect(() => validateEnv({ ...base, JOB_QUEUE_DRIVER: 'bullmq' })).toThrow(/REDIS_URL/);
      expect(() => validateEnv({ ...production, JOB_QUEUE_DRIVER: 'local' })).toThrow(
        /JOB_QUEUE_DRIVER/,
      );
    });

    it('refuses console and memory messaging in production', () => {
      expect(() => validateEnv({ ...production, SMS_DRIVER: 'console' })).toThrow(/SMS_DRIVER/);
      expect(() => validateEnv({ ...production, WHATSAPP_DRIVER: 'memory' })).toThrow(
        /WHATSAPP_DRIVER/,
      );
    });

    it('needs credentials for real providers', () => {
      expect(() => validateEnv({ ...base, SMS_DRIVER: 'notifylk' })).toThrow(/NOTIFYLK_USER_ID/);
      expect(() => validateEnv({ ...base, WHATSAPP_DRIVER: 'cloud' })).toThrow(
        /WHATSAPP_PHONE_NUMBER_ID/,
      );
    });
  });

  describe('online booking deposits (Phase 9)', () => {
    it('takes no deposits unless a payment provider is configured', () => {
      expect(validateEnv(base).PAYMENT_GATEWAY_DRIVER).toBe('none');
      expect(validateEnv(base).PAYHERE_SANDBOX).toBe(true);
    });

    it('refuses the test provider in production', () => {
      expect(() => validateEnv({ ...production, PAYMENT_GATEWAY_DRIVER: 'test' })).toThrow(
        /PAYMENT_GATEWAY_DRIVER/,
      );
      expect(validateEnv({ ...base, PAYMENT_GATEWAY_DRIVER: 'test' }).PAYMENT_GATEWAY_DRIVER).toBe(
        'test',
      );
    });

    it('needs the merchant id and secret for PayHere', () => {
      expect(() => validateEnv({ ...base, PAYMENT_GATEWAY_DRIVER: 'payhere' })).toThrow(
        /PAYHERE_MERCHANT_ID/,
      );
      const env = validateEnv({
        ...production,
        PAYMENT_GATEWAY_DRIVER: 'payhere',
        PAYHERE_MERCHANT_ID: '1211149',
        PAYHERE_MERCHANT_SECRET: 'merchant-secret',
        PAYHERE_SANDBOX: 'false',
      });
      expect(env.PAYHERE_SANDBOX).toBe(false);
    });
  });
});
