import { z } from "zod";
import { isUuid } from "@/features/customers/search";
import { istToIso } from "@/lib/format";

const localDateTime = z.string().trim().refine((v) => istToIso(v) !== null, "Choose a valid date and time").transform((v) => istToIso(v)!);

export const jobSchema = z.object({
  customerId: z.uuid("Choose the customer"),
  productId: z.string().trim().refine((v) => v === "" || isUuid(v), "Choose the appliance"),
  complaint: z.string().trim().min(3, "Describe the problem").max(2000, "The description is too long"),
  preferredAt: z.string().trim().default("").refine((v) => v === "" || istToIso(v) !== null, "Choose a valid preferred time").transform((v) => (v === "" ? null : istToIso(v))),
});

export const scheduleSchema = z.object({
  jobId: z.uuid(),
  assignedTo: z.uuid("Choose who will do the job"),
  scheduledAt: localDateTime,
});

export const statusSchema = z.object({
  jobId: z.uuid(),
  status: z.enum(["scheduled", "en_route", "arrived", "in_progress", "completed", "cancelled"]),
  note: z.string().trim().default("").refine((v) => v.length <= 500, "The note is too long"),
});
