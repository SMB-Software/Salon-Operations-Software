#!/bin/sh
# Runs once, when the Docker volume is first initialised.
# Creates the two runtime roles used by the API and a separate database for
# e2e tests. Migrations grant table privileges.
#   salon_app     DATABASE_URL         row-level security always applies
#   salon_system  DATABASE_SYSTEM_URL  BYPASSRLS; sign-in, onboarding, platform admin
# Existing volumes created before Phase 1: see scripts/db/README.md.
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<SQL
CREATE ROLE salon_app LOGIN PASSWORD '${SALON_APP_PASSWORD}'
  NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
CREATE ROLE salon_system LOGIN PASSWORD '${SALON_SYSTEM_PASSWORD}'
  NOSUPERUSER BYPASSRLS NOCREATEDB NOCREATEROLE;
CREATE DATABASE salon_test OWNER "$POSTGRES_USER";
SQL
