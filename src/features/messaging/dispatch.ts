import { createClient } from "@/lib/supabase/server";
import type { Context } from "@/server/context";
import { cloudConfig, sendTemplate } from "./whatsapp";
import { metaTemplateName, renderTemplate, type TemplateCode } from "./templates";

export type Outcome = {
  state: "simulated" | "accepted" | "skipped" | "failed" | "duplicate";
  /** Plain words for the person who pressed the button. Never claims delivery. */
  message: string;
};

type Queued = { id: string; channel: "whatsapp" | "sms"; status: string; skip_reason: string | null; to_phone: string; duplicate: boolean };

const SKIPPED = {
  no_consent: "Not sent: this customer has not agreed to WhatsApp or SMS messages. Record their consent on the customer page, or ask them to reply SUBSCRIBE on WhatsApp.",
  opted_out: "Not sent: this customer has opted out of messages.",
  sms_not_configured: "Not sent: SMS is not set up yet.",
} as const;

export async function whatsappNumberId(ctx: Context): Promise<string | null> {
  if (ctx.demo) return null;
  const r = await (await createClient()).from("messaging_settings").select("whatsapp_phone_number_id").eq("business_id", ctx.businessId).maybeSingle();
  return (r.data as { whatsapp_phone_number_id: string | null } | null)?.whatsapp_phone_number_id ?? null;
}

/** "cloud" only when the server has a WhatsApp token and this business has linked its number. */
export async function providerFor(ctx: Context): Promise<{ kind: "whatsapp_cloud"; phoneNumberId: string } | { kind: "simulator" }> {
  const number = await whatsappNumberId(ctx);
  return cloudConfig() && number ? { kind: "whatsapp_cloud", phoneNumberId: number } : { kind: "simulator" };
}

export type SendInput = {
  customerId: string;
  template: TemplateCode;
  values: string[];
  related?: { kind: "job" | "invoice" | "reminder"; id: string };
  dedupeKey?: string;
};

/**
 * Queue, send and record one message. Consent is checked in the database. A message the provider did not accept is
 * recorded as failed, and SMS is tried only if the customer allowed it. The simulator is always labelled.
 */
export async function sendToCustomer(ctx: Context, input: SendInput, fetchImpl: typeof fetch = fetch): Promise<Outcome> {
  if (ctx.demo) return { state: "skipped", message: "Demo mode: nothing is sent." };
  const { body, params } = renderTemplate(input.template, input.values);
  const provider = await providerFor(ctx);
  const db = await createClient();

  const queued = await db.rpc("queue_message", {
    p_customer_id: input.customerId, p_template: input.template, p_body: body, p_channel: "auto",
    p_related_kind: input.related?.kind, p_related_id: input.related?.id, p_dedupe_key: input.dedupeKey, p_provider: provider.kind,
  });
  if (queued.error) {
    return { state: "failed", message: queued.error.code === "42501" ? "You cannot message this customer." : "Could not queue the message. Please try again." };
  }
  const row = (queued.data as Queued[])[0];
  if (!row) return { state: "failed", message: "Could not queue the message. Please try again." };
  if (row.duplicate) return { state: "duplicate", message: "This message was already sent. Nothing new was sent." };
  if (row.status === "skipped") return { state: "skipped", message: SKIPPED[row.skip_reason as keyof typeof SKIPPED] ?? "Not sent." };

  const mark = (id: string, status: string, providerId?: string, error?: string) =>
    db.rpc("mark_message", { p_id: id, p_status: status, p_provider_message_id: providerId, p_error: error });

  if (row.channel === "sms") {
    // No SMS gateway is connected yet (it needs DLT registration), so this is recorded, never pretended.
    await mark(row.id, "skipped");
    return { state: "skipped", message: SKIPPED.sms_not_configured };
  }

  if (provider.kind === "simulator") {
    await mark(row.id, "sent", `sim-${row.id}`);
    return { state: "simulated", message: "Simulated only: nothing was sent to a real phone. WhatsApp is not connected yet." };
  }

  const result = await sendTemplate(cloudConfig()!, provider.phoneNumberId, row.to_phone, metaTemplateName(input.template), params, fetchImpl);
  if (result.ok) {
    await mark(row.id, "sent", result.id);
    return { state: "accepted", message: "Accepted by WhatsApp. Delivery updates will appear in Messages." };
  }
  await mark(row.id, "failed", undefined, result.error);
  const fallback = await db.rpc("queue_sms_fallback", { p_message_id: row.id });
  const sms = (fallback.data as { id: string }[] | null)?.[0];
  if (sms) {
    await mark(sms.id, "skipped");
    return { state: "failed", message: `WhatsApp did not accept it (${result.error}). SMS is not set up yet, so nothing was sent by SMS.` };
  }
  return { state: "failed", message: `WhatsApp did not accept it: ${result.error}` };
}
