# Database scripts

One-off SQL for environments. Nothing here runs automatically.

| Script                         | When                                                                      |
| ------------------------------ | ------------------------------------------------------------------------- |
| `enable-app-role-login.sql`    | Once per hosted environment, after the first `prisma migrate deploy`      |
| `enable-system-role-login.sql` | Once per hosted environment, after the Phase 1 migration has been applied |

## Local Docker volumes created before Phase 1

The init script only runs on a fresh volume. If your `salon-pgdata` volume predates
Phase 1, apply the migrations first, then give `salon_system` its dev password:

```bash
pnpm db:deploy
docker compose exec postgres psql -U postgres -d salon \
  -c "ALTER ROLE salon_system WITH LOGIN PASSWORD 'salon_system_dev_password'"
```

Roles are cluster-wide, so this also covers the `salon_test` database.
Alternatively `pnpm docker:down && docker volume rm salon-platform_salon-pgdata` and start again.
