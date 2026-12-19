// Defaults for e2e runs. A real database is optional: set TEST_DATABASE_URL
// (salon_app role) and TEST_MIGRATION_DATABASE_URL (owner role) to also run
// the database and tenant-isolation suites.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://salon_app:unused@127.0.0.1:1/unreachable';
process.env.DATABASE_ROLE_CHECK = process.env.TEST_DATABASE_URL ? 'enforce' : 'off';
process.env.SWAGGER_ENABLED = 'true';
process.env.LOG_LEVEL = 'error';
