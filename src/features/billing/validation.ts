import { z } from "zod";
import { isValidGstin, normaliseIndianMobile } from "@/features/business/validation";
import { rupeesToPaise } from "./money";

const price = z.string().refine((v) => rupeesToPaise(v) !== null, "Enter the price in rupees, like 1250 or 1250.50")
  .transform((v) => rupeesToPaise(v)!).refine((v) => v <= 100_000_000, "The price is too high");
const quantity = z.string().regex(/^\d{1,3}$/, "Quantity must be a whole number").transform(Number).refine((n) => n >= 1, "Quantity must be at least 1");
const gstRate = z.enum(["0", "5", "18", "40"]).transform(Number);
const description = z.string().trim().min(1, "Describe the item").max(200, "The description is too long");
const reason = z.string().trim().min(3, "Give a short reason").max(300, "The reason is too long");

export const estimateLineSchema = z.object({
  estimateId: z.uuid(), route: z.enum(["authorised", "independent"]),
  kind: z.enum(["labour", "part", "travel", "other"]), description, quantity, price, gstRate,
});
export const invoiceLineSchema = z.object({ invoiceId: z.uuid(), description, quantity, price, gstRate });

export const decisionSchema = z.object({
  estimateId: z.uuid(),
  decision: z.enum(["accepted", "declined"]),
  route: z.enum(["authorised", "independent", ""]).default("").transform((v) => v || null),
  note: z.string().trim().default("").refine((v) => v.length <= 500, "The note is too long"),
  ack: z.string().optional().transform((v) => v === "on"),
});

export const paymentSchema = z.object({
  invoiceId: z.uuid(),
  amount: z.string().refine((v) => (rupeesToPaise(v) ?? 0) > 0, "Enter an amount above zero").transform((v) => rupeesToPaise(v)!),
  method: z.enum(["cash", "upi", "card", "bank_transfer", "other"]),
  reference: z.string().trim().default("").refine((v) => v.length <= 100, "The reference is too long"),
});

export const reasonSchema = z.object({ id: z.uuid(), reason });

export const businessProfileSchema = z.object({
  address: z.string().trim().default("").refine((v) => v.length <= 300, "The address is too long"),
  gstin: z.string().trim().default("").transform((v) => v.toUpperCase()).refine((v) => v === "" || isValidGstin(v), "This GSTIN is not valid"),
  phone: z.string().trim().default("").refine((v) => v === "" || normaliseIndianMobile(v) !== null, "Enter a 10-digit Indian mobile number")
    .transform((v) => (v === "" ? "" : normaliseIndianMobile(v)!)),
  upiId: z.string().trim().default("").refine((v) => v === "" || /^[a-zA-Z0-9.\-_]{2,64}@[a-zA-Z0-9]{2,64}$/.test(v), "Enter a UPI ID like shopname@bank"),
});

export const WARRANTY_DISCLOSURE = {
  authorised: "If the manufacturer approves a warranty repair, the customer may pay less, or nothing. Warranty cover is not guaranteed until the manufacturer approves it. If it is refused, the customer pays this estimate.",
  independent: "Repair by someone who is not an authorised service provider can end or reduce any remaining manufacturer warranty, and the manufacturer may refuse later warranty claims on this appliance.",
} as const;

export const ROUTE_NAME = { authorised: "Manufacturer-authorised repair", independent: "Independent repair" } as const;
