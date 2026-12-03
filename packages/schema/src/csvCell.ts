/*
 * One cell of text that is meant for a spreadsheet, written so that it cannot run. Zod-free:
 * the server's CSV exports and the browser's "rows to paste again" share this one definition.
 *
 * A cell that begins with =, +, -, @, a tab or a carriage return is one a spreadsheet may read
 * as a formula. It is written with an apostrophe before it, which spreadsheets show as text.
 */

/** What a cell begins with when a spreadsheet could read it as a formula. */
export const FORMULA_START = /^[=+\-@\t\r]/;

/** A value as one quoted cell (RFC 4180), safe to open in a spreadsheet. */
export function csvCell(value: unknown): string {
  let s =
    value === null || value === undefined
      ? ""
      : Array.isArray(value)
        ? value.join("; ")
        : String(value);
  if (FORMULA_START.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
