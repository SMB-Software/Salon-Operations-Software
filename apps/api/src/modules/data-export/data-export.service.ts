import { Inject, Injectable, StreamableFile } from '@nestjs/common';
import { type DataExportManifest } from '@salon/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { RequestContext } from '../../common/context/request-context.js';
import { downloadFile, EXPORT_CONTENT_TYPES } from '../../common/export/file.js';
import { toRawCsv } from '../../common/export/table.js';
import { zip, type ZipEntry } from '../../common/export/zip.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { FILE_STORAGE, type FileStorage } from '../storage/file-storage.js';

/**
 * Tables with a tenant_id that hold nothing the business owns: replay keys,
 * token hashes and the job outbox (internal plumbing, pruned after a week).
 */
export const EXCLUDED_TABLES: ReadonlySet<string> = new Set([
  'idempotency_keys',
  'outbox_events',
  'verification_tokens',
]);
/** Uploaded files (receipts) stop being added once the archive holds this many bytes of them. */
export const MAX_EXPORT_FILE_BYTES = 200 * 1024 * 1024;
const TIMEOUT_MS = 120_000;
const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

type Tx = Prisma.TransactionClient;
type Row = Record<string, string | null>;

/**
 * The tenant data export (G-12): everything the business has stored, as one
 * ZIP of CSV files (one per table, every value as Postgres prints it), the
 * people with access, the uploaded receipts, and a manifest. The tables come
 * from the catalogue, not a list in code, so a table added later is exported
 * without anyone remembering to add it. One REPEATABLE READ transaction gives
 * a consistent snapshot; RLS plus an explicit tenant filter keep it to the
 * caller's tenant.
 */
@Injectable()
export class DataExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
  ) {}

  async export(): Promise<StreamableFile> {
    const tenantId = RequestContext.requireTenantId();
    const { entries, manifest } = await this.prisma.withTenant(
      tenantId,
      async (tx) => {
        const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } });
        const entries: ZipEntry[] = [];
        const tables: DataExportManifest['tables'] = [];
        const add = (name: string, headers: string[], rows: Row[]) => {
          const file = `tables/${name}.csv`;
          entries.push({
            name: file,
            data: toRawCsv(
              headers,
              rows.map((r) => headers.map((h) => r[h] ?? null)),
            ),
          });
          tables.push({ name, file, rows: rows.length });
        };

        const [tenantRow] = await this.rows(tx, 'tenants', Prisma.sql`id = ${tenantId}::uuid`);
        add('tenants', await this.columns(tx, 'tenants'), tenantRow ? [tenantRow] : []);

        for (const table of await this.tenantTables(tx)) {
          const rows = await this.rows(tx, table, Prisma.sql`tenant_id = ${tenantId}::uuid`);
          add(table, await this.columns(tx, table), rows);
        }

        // Who the user ids in the other tables are (users have no tenant_id).
        const members = await tx.tenantMembership.findMany({
          where: { tenantId },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            userId: true,
            status: true,
            user: { select: { email: true, fullName: true, phone: true } },
          },
        });
        const memberColumns = ['membership_id', 'user_id', 'email', 'full_name', 'phone', 'status'];
        add(
          'members',
          memberColumns,
          members.map((m) => ({
            membership_id: m.id,
            user_id: m.userId,
            email: m.user.email,
            full_name: m.user.fullName,
            phone: m.user.phone,
            status: m.status,
          })),
        );

        const files: DataExportManifest['files'] = [];
        let filesSkipped = 0;
        let fileBytes = 0;
        const attachments = await tx.expenseAttachment.findMany({
          where: { tenantId },
          orderBy: { createdAt: 'asc' },
          select: { storageKey: true, sizeBytes: true },
        });
        for (const a of attachments) {
          if (fileBytes + a.sizeBytes > MAX_EXPORT_FILE_BYTES) {
            filesSkipped += 1;
            continue;
          }
          const body = await this.storage.get(a.storageKey);
          if (!body) {
            filesSkipped += 1;
            continue;
          }
          const path = `files/${a.storageKey}`;
          entries.push({ name: path, data: body });
          files.push({ path, sizeBytes: body.length });
          fileBytes += body.length;
        }

        const manifest: DataExportManifest = {
          format: 'salon-data-export',
          version: 1,
          exportedAt: new Date().toISOString(),
          tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug },
          tables,
          files,
          filesSkipped,
        };

        await this.audit.record(tx, {
          action: 'data.exported',
          entityType: 'tenant',
          entityId: tenantId,
          metadata: {
            tables: tables.length,
            rows: tables.reduce((n, t) => n + t.rows, 0),
            files: files.length,
            filesSkipped,
          },
        });
        return { entries, manifest };
      },
      { timeoutMs: TIMEOUT_MS, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    entries.unshift({
      name: 'manifest.json',
      data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8'),
    });
    const day = manifest.exportedAt.slice(0, 10);
    return downloadFile(
      zip(entries),
      `${manifest.tenant.slug}-data-${day}.zip`,
      EXPORT_CONTENT_TYPES.zip,
    );
  }

  /** Tables with a tenant_id the app role can read, minus the exclusions, by name. */
  private async tenantTables(tx: Tx): Promise<string[]> {
    const found = await tx.$queryRaw<{ name: string }[]>`
      SELECT c.table_name AS name
        FROM information_schema.columns c
        JOIN information_schema.tables t
          ON t.table_schema = c.table_schema AND t.table_name = c.table_name
       WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id'
         AND t.table_type = 'BASE TABLE'
         AND has_table_privilege(format('%I.%I', c.table_schema, c.table_name), 'SELECT')
       ORDER BY c.table_name`;
    return found.map((r) => r.name).filter((n) => IDENTIFIER.test(n) && !EXCLUDED_TABLES.has(n));
  }

  private async columns(tx: Tx, table: string): Promise<string[]> {
    const found = await tx.$queryRaw<{ name: string }[]>`
      SELECT column_name AS name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = ${table}
       ORDER BY ordinal_position`;
    return found.map((r) => r.name);
  }

  /**
   * Every row as column → text, exactly as Postgres prints the value
   * (jsonb_each_text), so decimals keep every digit and dates their form.
   */
  private async rows(tx: Tx, table: string, where: Prisma.Sql): Promise<Row[]> {
    if (!IDENTIFIER.test(table)) throw new Error(`Unexpected table name ${table}`);
    const found = await tx.$queryRaw<{ r: Row }[]>`
      SELECT (SELECT jsonb_object_agg(key, value) FROM jsonb_each_text(to_jsonb(x))) AS r
        FROM ${Prisma.raw(`public."${table}"`)} x
       WHERE ${where}
       ORDER BY 1`;
    return found.map((f) => f.r);
  }
}
