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

    SWAGGER_ENABLED: booleanFromString.optional(),

    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'log', 'debug', 'verbose']).default('log'),
    LOG_FORMAT: z.enum(['json', 'pretty']).optional(),

    THROTTLE_TTL_MS: z.coerce.number().int().positive().default(60_000),
    THROTTLE_LIMIT: z.coerce.number().int().positive().default(300),
  })
  .transform((env) => {
    const isProduction = env.NODE_ENV === 'production';
    return {
      ...env,
      // Secure defaults that depend on NODE_ENV.
      DATABASE_ROLE_CHECK: env.DATABASE_ROLE_CHECK ?? (isProduction ? 'enforce' : 'warn'),
      SWAGGER_ENABLED: env.SWAGGER_ENABLED ?? !isProduction,
      LOG_FORMAT: env.LOG_FORMAT ?? (isProduction ? 'json' : 'pretty'),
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
