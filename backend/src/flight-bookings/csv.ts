/**
 * CSV for spreadsheet apps (FLT-29 passenger export), following RFC 4180:
 * every cell quoted, quotes doubled, CRLF line ends, UTF-8 with a byte order
 * mark so Excel shows non-Latin names correctly.
 *
 * Cells starting with = + - @ tab or CR get a leading apostrophe, so a value
 * typed by a user can never run as a formula when the file is opened
 * (CSV/formula injection).
 */
export function csvCell(value: string | number | null | undefined): string {
  let text = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return '﻿' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}
