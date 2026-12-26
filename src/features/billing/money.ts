export const GST_RATES = [0, 5, 18, 40] as const;
export type GstRate = (typeof GST_RATES)[number];

export type MoneyLine = { quantity: number; unitPricePaise: number; gstRatePercent: number };

/** "1,250.50" or "1250" to integer paise. Null when not a plain amount with at most two decimals. */
export function rupeesToPaise(input: string): number | null {
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(input.trim().replace(/[,\s₹]/g, ""));
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || 0);
}

export const paiseToRupeesText = (paise: number) => (paise / 100).toFixed(2);

export const lineTaxable = (l: MoneyLine) => l.quantity * l.unitPricePaise;

/** Rounds half up to the paisa. Must match the database's generated column. */
export const lineTax = (l: MoneyLine) => Math.floor((lineTaxable(l) * l.gstRatePercent + 50) / 100);

export function totals(lines: MoneyLine[]) {
  const byRate = new Map<number, { taxable: number; tax: number }>();
  let subtotal = 0;
  let tax = 0;
  for (const l of lines) {
    const taxable = lineTaxable(l);
    const t = lineTax(l);
    subtotal += taxable;
    tax += t;
    const row = byRate.get(l.gstRatePercent) ?? { taxable: 0, tax: 0 };
    byRate.set(l.gstRatePercent, { taxable: row.taxable + taxable, tax: row.tax + t });
  }
  return { subtotal, tax, total: subtotal + tax, byRate: [...byRate].sort((a, b) => a[0] - b[0]) };
}

/** Local repair services are taxed as CGST plus SGST in equal halves. The odd paisa goes to SGST. */
export function gstSplit(tax: number) {
  const cgst = Math.floor(tax / 2);
  return { cgst, sgst: tax - cgst };
}

export function upiLink(p: { vpa: string; name: string; amountPaise: number; note: string }) {
  const q = new URLSearchParams({ pa: p.vpa, pn: p.name, am: paiseToRupeesText(p.amountPaise), cu: "INR", tn: p.note });
  return `upi://pay?${q.toString().replace(/\+/g, "%20")}`;
}
