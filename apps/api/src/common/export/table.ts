/**
 * A report as tables, written as CSV or XLSX (BR-F4). Money stays a decimal
 * string until the writer: CSV prints it as is, XLSX stores it as a number
 * with a two-decimal format, so totals in Excel add up.
 */
export type ColumnKind = 'text' | 'money' | 'number' | 'date';

export interface Column {
  header: string;
  kind?: ColumnKind;
}

export type Cell = string | number | null | undefined;

export interface Sheet {
  /** Worksheet name (XLSX) or section title (CSV). */
  name: string;
  columns: Column[];
  rows: Cell[][];
}

export const col = (header: string, kind: ColumnKind = 'text'): Column => ({ header, kind });

/**
 * A text cell that a spreadsheet would read as a formula (=, +, -, @, tab,
 * carriage return) gets a leading apostrophe (OWASP CSV injection).
 */
export function neutraliseFormula(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function csvField(value: Cell, kind: ColumnKind): string {
  if (value === null || value === undefined) return '';
  const text = kind === 'text' ? neutraliseFormula(String(value)) : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * CSV (RFC 4180) with a UTF-8 byte order mark so Excel reads Sinhala and
 * Tamil. Several sheets become sections: a title line, the table, a blank line.
 */
export function toCsv(sheets: readonly Sheet[]): Buffer {
  const lines: string[] = [];
  sheets.forEach((sheet, i) => {
    if (sheets.length > 1) {
      if (i > 0) lines.push('');
      lines.push(csvField(sheet.name, 'text'));
    }
    lines.push(sheet.columns.map((c) => csvField(c.header, 'text')).join(','));
    for (const row of sheet.rows) {
      lines.push(sheet.columns.map((c, j) => csvField(row[j], c.kind ?? 'text')).join(','));
    }
  });
  return Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
}

/**
 * Machine-readable CSV (RFC 4180, UTF-8, no byte order mark) with every value
 * exactly as stored: no formula guard, since `-12.50` must stay `-12.50`.
 * Null is an empty field; an empty string is `""`. For the tenant data export,
 * which is read by import tools rather than opened as a report.
 */
export function toRawCsv(headers: readonly string[], rows: readonly (string | null)[][]): Buffer {
  const field = (value: string | null): string =>
    value === null
      ? ''
      : value === '' || /[",\r\n]/.test(value)
        ? `"${value.replace(/"/g, '""')}"`
        : value;
  const lines = [headers.map(field), ...rows.map((r) => r.map(field))].map((r) => r.join(','));
  return Buffer.from(`${lines.join('\r\n')}\r\n`, 'utf8');
}
