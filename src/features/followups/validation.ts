import { z } from "zod";
import { rupeesToPaise } from "@/features/billing/money";

const optionalUuid = z.string().default("").transform((v) => v || null).pipe(z.uuid().nullable());
const text = (max: number, label: string) => z.string().trim().default("").refine((v) => v.length <= max, `${label} is too long`);
const date = z.string().refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)), "Enter a valid date");
const price = z.string().refine((v) => rupeesToPaise(v) !== null, "Enter the price in rupees, like 4500 or 4500.50")
  .transform((v) => rupeesToPaise(v)!).refine((v) => v <= 100_000_000, "The price is too high");

export const CLAIM_STATUSES = ["draft", "submitted", "approved", "rejected", "withdrawn"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const claimCreateSchema = z.object({
  productId: z.uuid(), jobId: optionalUuid, reference: text(60, "The claim number"), remarks: text(500, "The remarks"),
});
export const claimStatusSchema = z.object({
  claimId: z.uuid(), status: z.enum(CLAIM_STATUSES), reference: text(60, "The claim number"), note: text(500, "The note"),
});

export const amcCreateSchema = z.object({
  productId: z.uuid(), start: date,
  term: z.enum(["12", "24", "36"]).transform(Number),
  visits: z.enum(["1", "2", "3", "4"]).transform(Number),
  price, notes: text(300, "The notes"),
});
export const amcPaidSchema = z.object({
  id: z.uuid(),
  amount: z.string().refine((v) => (rupeesToPaise(v) ?? 0) > 0, "Enter an amount above zero").transform((v) => rupeesToPaise(v)!),
  method: z.enum(["cash", "upi", "card", "bank_transfer", "other"]),
  paidOn: z.string().default("").transform((v) => v || null).pipe(date.nullable()),
});
export const amcCancelSchema = z.object({ id: z.uuid(), reason: z.string().trim().min(3, "Give a short reason").max(300, "The reason is too long") });
export const reminderSchema = z.object({
  kind: z.enum(["invoice_overdue", "warranty_expiring", "amc_expiring", "amc_visit_due"]),
  subjectId: z.uuid(), periodKey: z.string().min(1).max(40),
});

/** The only moves the database allows. The form shows just these. */
export const NEXT_CLAIM_STATUS: Record<ClaimStatus, ClaimStatus[]> = {
  draft: ["submitted", "withdrawn"], submitted: ["approved", "rejected", "withdrawn"], rejected: ["submitted"], approved: [], withdrawn: [],
};
export const CLAIM_LABEL: Record<ClaimStatus, string> = {
  draft: "Draft, not sent yet", submitted: "Submitted to the manufacturer", approved: "Approved by the manufacturer",
  rejected: "Rejected by the manufacturer", withdrawn: "Withdrawn",
};
export const CLAIM_ACTION: Record<ClaimStatus, string> = {
  draft: "Draft", submitted: "Mark as submitted", approved: "Manufacturer approved", rejected: "Manufacturer rejected", withdrawn: "Withdraw the claim",
};
