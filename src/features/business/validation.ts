import { z } from "zod";

const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function isValidGstin(value: string): boolean {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = GSTIN_CHARS.indexOf(value[i]!) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36] === value[14];
}

/** Returns +91XXXXXXXXXX, or null when not an Indian mobile number. */
export function normaliseIndianMobile(value: string): string | null {
  const digits = value.replace(/[\s\-()]/g, "").replace(/^(\+91|91(?=\d{10}$)|0(?=\d{10}$))/, "");
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
}

const optional = z.string().trim().default("");
const pincode = optional.refine((v) => v === "" || /^[1-9]\d{5}$/.test(v), "Enter a 6-digit PIN code");

export const businessSchema = z.object({
  businessName: z.string().trim().min(2, "Enter the business name").max(120),
  ownerName: z.string().trim().min(1, "Enter your name").max(80),
  branchName: z.string().trim().min(2, "Enter a branch name").max(80),
  city: optional,
  pincode,
  phone: optional
    .refine((v) => v === "" || normaliseIndianMobile(v) !== null, "Enter a 10-digit Indian mobile number")
    .transform((v) => (v === "" ? "" : normaliseIndianMobile(v)!)),
  gstin: optional.transform((v) => v.toUpperCase()).refine((v) => v === "" || isValidGstin(v), "This GSTIN is not valid"),
});

export const branchSchema = z.object({
  name: z.string().trim().min(2, "Enter a branch name").max(80),
  city: optional,
  pincode,
});
