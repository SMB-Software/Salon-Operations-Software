'use client';

import { DatabaseBackup, Download, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useDataExport } from '@/features/reports/api/use-reports';
import { errorMessage } from '@/lib/form-errors';
import { usePermission } from '@/stores/session-store';

/**
 * Settings → Your data (G-12): the owner downloads everything the business
 * has stored, to keep a copy or move to other software. Audited.
 */
export function DataExportPanel() {
  const allowed = usePermission('data.export');
  const exporter = useDataExport();
  if (!allowed) {
    return (
      <EmptyState
        icon={DatabaseBackup}
        title="Owners only"
        description="Only a business owner can download the business's data."
      />
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Download your business data</CardTitle>
        <CardDescription>
          A ZIP file with every record as a CSV file (clients, appointments, sales, staff, pay,
          stock, expenses and more), the team list, uploaded receipts and a manifest.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <FormAlert tone="info">
          The file holds personal data about your clients and staff. Store it safely and delete
          copies you no longer need. Each download is recorded in the audit log, and a few are
          allowed per hour.
        </FormAlert>
        <Button
          disabled={exporter.isPending}
          onClick={() =>
            exporter.mutate(undefined, {
              onSuccess: () => toast.success('Download started'),
              onError: (error) => toast.error(errorMessage(error)),
            })
          }
        >
          {exporter.isPending ? (
            <Loader2 className="animate-spin" aria-hidden />
          ) : (
            <Download aria-hidden />
          )}
          {exporter.isPending ? 'Preparing…' : 'Download data (ZIP)'}
        </Button>
      </CardContent>
    </Card>
  );
}
