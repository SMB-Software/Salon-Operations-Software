import { StreamableFile } from '@nestjs/common';
import type { ExportFormat } from '@salon/shared';
import { contentDisposition } from '../../modules/storage/file-content.js';
import { type Sheet, toCsv } from './table.js';
import { toXlsx } from './xlsx.js';

export const EXPORT_CONTENT_TYPES: Record<ExportFormat | 'zip', string> = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  zip: 'application/zip',
};

/** A download: `<baseName>.<format>`, sent as an attachment. */
export function downloadFile(body: Buffer, fileName: string, type: string): StreamableFile {
  return new StreamableFile(body, {
    type,
    disposition: contentDisposition('attachment', fileName),
    length: body.length,
  });
}

/** Sheets written in the asked format and sent as a download. */
export function exportSheets(
  format: ExportFormat,
  baseName: string,
  sheets: readonly Sheet[],
): { file: StreamableFile; bytes: number; rows: number } {
  const body = format === 'xlsx' ? toXlsx(sheets) : toCsv(sheets);
  return {
    file: downloadFile(body, `${baseName}.${format}`, EXPORT_CONTENT_TYPES[format]),
    bytes: body.length,
    rows: sheets.reduce((n, s) => n + s.rows.length, 0),
  };
}
