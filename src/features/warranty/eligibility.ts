export type WarrantyInput = {
  purchaseDate: string | null;
  warrantyMonths: number | null;
  extendedMonths?: number;
  hasProofOfPurchase?: boolean;
};

export type WarrantyCheck =
  | { status: "unknown"; reason: string }
  | { status: "within_period" | "expired"; endsOn: string; daysLeft: number; needsProof: boolean };

const DAY = 86_400_000;

/** Last day of the period: the day before the same date `months` later, clamped to month length. */
export function warrantyEndDate(purchaseDate: string, months: number): string {
  const [y, m, d] = purchaseDate.split("-").map(Number) as [number, number, number];
  const lastDay = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  const anniversary = Date.UTC(y, m - 1 + months, Math.min(d, lastDay));
  // When clamped (31 Jan + 1 month), the clamped month end is itself the last covered day.
  return new Date(d > lastDay ? anniversary : anniversary - DAY).toISOString().slice(0, 10);
}

/**
 * Date check only. "within_period" never means free or approved:
 * the outcome depends on the warranty conditions and the manufacturer.
 */
export function checkWarranty(input: WarrantyInput, today: string): WarrantyCheck {
  const { purchaseDate, warrantyMonths, extendedMonths = 0 } = input;
  if (!purchaseDate) return { status: "unknown", reason: "Purchase date is not recorded" };
  if (warrantyMonths === null) return { status: "unknown", reason: "Warranty period is not recorded" };
  const months = warrantyMonths + extendedMonths;
  if (months <= 0) return { status: "unknown", reason: "No warranty period applies" };
  if (purchaseDate > today) return { status: "unknown", reason: "Purchase date is in the future" };
  const endsOn = warrantyEndDate(purchaseDate, months);
  const daysLeft = Math.round((Date.parse(endsOn) - Date.parse(today)) / DAY);
  return { status: daysLeft >= 0 ? "within_period" : "expired", endsOn, daysLeft, needsProof: !input.hasProofOfPurchase };
}
