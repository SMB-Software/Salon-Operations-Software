import { validateEnv } from './env.schema.js';

const base = { DATABASE_URL: 'postgresql://salon_app:pw@localhost:5432/salon' };

describe('validateEnv', () => {
  it('applies development defaults', () => {
    const env = validateEnv(base);
    expect(env.PORT).toBe(4000);
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:3000']);
    expect(env.SWAGGER_ENABLED).toBe(true);
    expect(env.LOG_FORMAT).toBe('pretty');
    expect(env.DATABASE_ROLE_CHECK).toBe('warn');
  });

  it('applies secure production defaults', () => {
    const env = validateEnv({ ...base, NODE_ENV: 'production' });
    expect(env.SWAGGER_ENABLED).toBe(false);
    expect(env.LOG_FORMAT).toBe('json');
    expect(env.DATABASE_ROLE_CHECK).toBe('enforce');
  });

  it('parses comma-separated CORS origins', () => {
    const env = validateEnv({ ...base, CORS_ORIGINS: 'https://a.example, https://b.example' });
    expect(env.CORS_ORIGINS).toEqual(['https://a.example', 'https://b.example']);
  });

  it('rejects a missing or non-postgres DATABASE_URL', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
    expect(() => validateEnv({ DATABASE_URL: 'mysql://x@y/z' })).toThrow(/DATABASE_URL/);
  });

  it('rejects malformed booleans instead of guessing', () => {
    expect(() => validateEnv({ ...base, SWAGGER_ENABLED: 'yes' })).toThrow(/SWAGGER_ENABLED/);
  });
});
