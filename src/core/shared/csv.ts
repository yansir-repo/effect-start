/**
 * CSV cells are a security boundary too: a title starting with `=`, `+`, `-`,
 * `@`, tab or CR can become a spreadsheet formula. Prefix it with `'` and quote
 * anything containing a delimiter, quote, CR or LF.
 */
const FORMULA_PREFIX = /^\s*[=+\-@\t\r]/;

export const csvCell = (value: string): string => {
  const neutralized = FORMULA_PREFIX.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(neutralized) ? `"${neutralized.replaceAll('"', '""')}"` : neutralized;
};

/** A header row and data rows, every cell through `csvCell`, lines joined by LF. */
export const toCsv = (
  header: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string>>,
): string => [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\n");
