import { z } from "zod";

export const jobMessageSchema = z.object({ jobId: z.uuid(), template: z.enum(["appointment_scheduled", "job_completed"]) });
export const invoiceMessageSchema = z.object({ invoiceId: z.uuid() });
export const reminderMessageSchema = z.object({
  kind: z.enum(["invoice_overdue", "warranty_expiring", "amc_expiring", "amc_visit_due"]),
  subjectId: z.uuid(), periodKey: z.string().min(1).max(40),
});
export const simulateSchema = z.object({
  from: z.string().trim().min(1, "Enter the customer's mobile number"),
  body: z.string().trim().min(1, "Type a message").max(500, "Keep the message under 500 characters"),
});
export const settingsSchema = z.object({
  phoneNumberId: z.string().trim().default("").refine((v) => v === "" || /^\d{5,20}$/.test(v), "The WhatsApp phone number ID is 5 to 20 digits"),
});
export const handledSchema = z.object({ id: z.uuid() });
