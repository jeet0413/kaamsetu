import { z } from "zod";
import { todayInIndia } from "@/lib/format";

const optional = z.string().trim().default("");
const months = (label: string) =>
  optional.refine((v) => v === "" || (/^\d{1,3}$/.test(v) && Number(v) <= 240), `${label} must be 0 to 240 months`);

export const productSchema = z.object({
  customerId: z.uuid("Choose the customer"),
  brand: z.string().trim().min(1, "Enter the brand").max(60),
  model: z.string().trim().min(1, "Enter the model").max(80),
  serial: optional.transform((v) => v.replace(/\s+/g, "").toUpperCase()),
  invoiceNumber: optional,
  purchaseDate: optional.refine((v) => v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))), "Enter a valid purchase date")
    .refine((v) => v === "" || v <= todayInIndia(), "The purchase date cannot be in the future"),
  warrantyType: z.enum(["manufacturer", "extended", "service_contract", "none"]),
  warrantyMonths: months("Warranty"),
  extendedMonths: months("Extended warranty"),
  soldByBusiness: z.enum(["yes", "no"]).transform((v) => v === "yes"),
  proofOnFile: z.string().optional().transform((v) => v === "on"),
  notes: optional.refine((v) => v.length <= 1000, "Notes are too long"),
});
