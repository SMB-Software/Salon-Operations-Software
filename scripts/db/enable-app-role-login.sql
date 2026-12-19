-- Run ONCE per hosted environment (e.g. Supabase SQL editor), AFTER the first
-- `prisma migrate deploy` has created the salon_app role.
-- Replace the placeholder with a generated secret (e.g. `openssl rand -base64 32`)
-- and store it only in the environment's secret manager.
--
-- Then set DATABASE_URL to connect as salon_app. Through the Supabase pooler
-- the user name is "salon_app.<project-ref>".

ALTER ROLE salon_app WITH LOGIN PASSWORD 'REPLACE_WITH_GENERATED_SECRET';

-- Verify: both must be false.
SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'salon_app';
