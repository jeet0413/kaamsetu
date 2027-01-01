/** Cells that start with these characters can run as formulas when a spreadsheet opens the file. */
const FORMULA_START = /^[=+\-@\t\r]/;

/** A plain signed number, such as a phone number "+919876543210", cannot run anything. */
const PLAIN_NUMBER = /^[+-]\d+(\.\d+)?$/;

export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (typeof value === "string" && FORMULA_START.test(text) && !PLAIN_NUMBER.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** UTF-8 with a byte order mark so Excel reads Hindi and Marathi names correctly. */
export function toCsv(header: readonly string[], rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  return "\uFEFF" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
