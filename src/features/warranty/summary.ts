import { formatDate } from "@/lib/format";
import { checkWarranty } from "./eligibility";

type Input = {
  purchaseDate: string | null; warrantyMonths: number | null; extendedMonths: number;
  proofOnFile: boolean; soldByBusiness?: boolean; warrantyType?: string;
};

/** Plain-language result of the date check plus what is still unconfirmed. Never says "free" or "approved". */
export function warrantySummary(p: Input, today: string): { headline: string; points: string[] } {
  const w = checkWarranty(p, today);
  const points: string[] = [];
  let headline: string;
  if (w.status === "unknown") {
    headline = `Cannot tell from the records: ${w.reason.toLowerCase()}`;
    points.push("Ask the customer for the invoice or warranty card.");
  } else if (w.status === "expired") {
    headline = `Warranty period ended on ${formatDate(w.endsOn)}`;
    points.push("Check for a longer warranty on parts such as compressors before quoting a paid repair.");
  } else {
    headline = `Within the warranty period until ${formatDate(w.endsOn)}`;
    points.push(w.daysLeft <= 30 ? `Only ${w.daysLeft} day${w.daysLeft === 1 ? "" : "s"} of the period remain.` : "Coverage still depends on the warranty conditions.");
    points.push(p.proofOnFile ? "Proof of purchase has been seen." : "Proof of purchase is not recorded; the manufacturer will usually ask for it.");
    points.push("A free repair needs the manufacturer's approval.");
  }
  if (p.warrantyType === "none") points.push("This appliance was recorded as having no warranty.");
  if (p.soldByBusiness === false) points.push("You did not sell this appliance, so confirm the purchase details with the customer.");
  return { headline, points };
}
