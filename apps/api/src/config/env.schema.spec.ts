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
});
