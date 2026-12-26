export const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/** Digits search the phone number; anything else searches the name. Wildcards typed by the user are literal. */
export function customerSearch(query: string) {
  const trimmed = query.trim().slice(0, 80);
  if (!trimmed) return null;
  if (/^[+\d\s\-()]+$/.test(trimmed)) {
    let text = trimmed.replace(/\D/g, "");
    if (text.length === 11 && text.startsWith("0")) text = text.slice(1);
    if (text) return { column: "phone" as const, text, pattern: `%${text}%` };
  }
  return { column: "name" as const, text: trimmed, pattern: `%${trimmed.replace(/[\\%_]/g, "\\$&")}%` };
}
