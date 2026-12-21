import { z } from "zod";
import { normaliseIndianMobile } from "@/features/business/validation";

const optional = z.string().trim().default("");

export const customerSchema = z.object({
  name: z.string().trim().min(1, "Enter the customer's name").max(120),
  phone: z.string().refine((v) => normaliseIndianMobile(v) !== null, "Enter a 10-digit Indian mobile number").transform((v) => normaliseIndianMobile(v)!),
  email: optional.refine((v) => v === "" || z.email().safeParse(v).success, "Enter a valid email address"),
  address: optional.refine((v) => v.length <= 500, "The address is too long"),
  pincode: optional.refine((v) => v === "" || /^[1-9]\d{5}$/.test(v), "Enter a 6-digit PIN code"),
});

export const consentSchema = z.object({
  channel: z.enum(["whatsapp", "sms", "email"]),
  purpose: z.enum(["service", "marketing"]),
  granted: z.enum(["yes", "no"]).transform((v) => v === "yes"),
  source: z.string().trim().min(2, "Say how the customer told you").max(200),
});
