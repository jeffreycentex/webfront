/**
 * CSV export (RFC 4180) for spreadsheets. Used by Finance and Mileage monthly / yearly exports.
 *
 * - Fields are quoted when they contain a comma, quote, CR or LF; quotes are doubled.
 * - Rows end with CRLF; the file starts with a UTF-8 BOM so Excel reads accented text.
 * - Formula injection: a TEXT cell starting with = + - @ tab or CR is prefixed with ' so Excel,
 *   Numbers and Sheets show it as text instead of running it. Numbers (`number` values) are
 *   written as plain numbers and never prefixed, so negative amounts stay numeric.
 */

export type CsvCell = string | number | boolean | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return '';
  let s: string;
  if (typeof value === 'number') {
    s = Number.isFinite(value) ? String(value) : '';
  } else if (typeof value === 'boolean') {
    s = value ? 'Yes' : 'No';
  } else {
    s = FORMULA_START.test(value) ? `'${value}` : value;
  }
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The CSV text (BOM, header row, data rows, CRLF line ends). */
export function toCsv(header: readonly string[], rows: readonly (readonly CsvCell[])[]): string {
  const lines = [header, ...rows].map((r) => r.map(csvCell).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}

/** Make the browser download `text` as `filename` (text/csv). */
export function downloadCsv(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
