-- Run ONCE per hosted environment (e.g. Supabase SQL editor), AFTER the Phase 1
-- migration (20261219120000_phase1_core_platform) has created salon_system.
-- Use a generated secret (e.g. `openssl rand -base64 32`) different from the
-- salon_app password, stored only in the environment's secret manager.
--
-- Then set DATABASE_SYSTEM_URL to connect as salon_system. Through the Supabase
-- pooler the user name is "salon_system.<project-ref>".

ALTER ROLE salon_system WITH LOGIN PASSWORD 'REPLACE_WITH_GENERATED_SECRET';

-- Verify: rolsuper must be false, rolbypassrls true, and it must own no tables.
SELECT r.rolname, r.rolsuper, r.rolbypassrls,
       (SELECT count(*) FROM pg_tables t WHERE t.tableowner = r.rolname) AS owned_tables
  FROM pg_roles r WHERE r.rolname = 'salon_system';
