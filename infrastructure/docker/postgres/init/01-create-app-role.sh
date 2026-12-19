#!/bin/sh
# Runs once, when the Docker volume is first initialised.
# Creates the restricted runtime role used by the API (DATABASE_URL) and a
# separate database for e2e tests. Migrations grant table privileges.
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<SQL
CREATE ROLE salon_app LOGIN PASSWORD '${SALON_APP_PASSWORD}'
  NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
CREATE DATABASE salon_test OWNER "$POSTGRES_USER";
SQL
