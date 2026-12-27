import { z } from "zod";

export type SendResult = { ok: true; id: string } | { ok: false; error: string };
export type CloudConfig = { token: string; version: string; language: string };

/** The server needs these to talk to WhatsApp. Without the token, messages go to the labelled simulator. */
export function cloudConfig(env: NodeJS.ProcessEnv = process.env): CloudConfig | null {
  if (!env.WHATSAPP_ACCESS_TOKEN) return null;
  return { token: env.WHATSAPP_ACCESS_TOKEN, version: env.WHATSAPP_GRAPH_VERSION || "v24.0", language: env.WHATSAPP_TEMPLATE_LANGUAGE || "en" };
}

const digitsOnly = (phone: string) => phone.replace(/\D/g, "");

async function post(cfg: CloudConfig, phoneNumberId: string, payload: unknown, fetchImpl: typeof fetch): Promise<SendResult> {
  try {
    const res = await fetchImpl(`https://graph.facebook.com/${cfg.version}/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json().catch(() => null)) as { messages?: { id?: string }[]; error?: { message?: string; code?: number } } | null;
    const id = json?.messages?.[0]?.id;
    if (res.ok && id) return { ok: true, id };
    // Never echo the response wholesale: keep to the error text WhatsApp gives.
    return { ok: false, error: (json?.error?.message ?? `WhatsApp returned status ${res.status}`).slice(0, 200) };
  } catch {
    return { ok: false, error: "Could not reach WhatsApp" };
  }
}

export function sendTemplate(
  cfg: CloudConfig, phoneNumberId: string, to: string, name: string, params: string[], fetchImpl: typeof fetch = fetch,
): Promise<SendResult> {
  return post(cfg, phoneNumberId, {
    messaging_product: "whatsapp", to: digitsOnly(to), type: "template",
    template: { name, language: { code: cfg.language }, components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }] },
  }, fetchImpl);
}

export function sendText(cfg: CloudConfig, phoneNumberId: string, to: string, body: string, fetchImpl: typeof fetch = fetch): Promise<SendResult> {
  return post(cfg, phoneNumberId, { messaging_product: "whatsapp", to: digitsOnly(to), type: "text", text: { body } }, fetchImpl);
}

// Incoming webhook ---------------------------------------------------------------------------------------------

export type InboundEvent = { phoneNumberId: string; from: string; id: string; body: string; at: Date };
export type StatusEvent = { id: string; status: "sent" | "delivered" | "read" | "failed"; error?: string };

const payloadSchema = z.object({
  entry: z.array(z.object({
    changes: z.array(z.object({
      field: z.string().optional(),
      value: z.object({
        metadata: z.object({ phone_number_id: z.string() }).optional(),
        messages: z.array(z.object({ id: z.string(), from: z.string(), timestamp: z.string().optional(), type: z.string().optional(), text: z.object({ body: z.string() }).optional() })).optional(),
        statuses: z.array(z.object({ id: z.string(), status: z.string(), errors: z.array(z.object({ title: z.string().optional(), message: z.string().optional(), code: z.number().optional() })).optional() })).optional(),
      }).optional(),
    })).default([]),
  })).default([]),
});

/** A POST can batch many updates, so every item is returned. Anything unrecognised is ignored, not an error. */
export function parseWebhook(payload: unknown): { messages: InboundEvent[]; statuses: StatusEvent[] } {
  const out = { messages: [] as InboundEvent[], statuses: [] as StatusEvent[] };
  const parsed = payloadSchema.safeParse(payload);
  if (!parsed.success) return out;
  for (const entry of parsed.data.entry) {
    for (const change of entry.changes) {
      const value = change.value;
      if (!value) continue;
      const phoneNumberId = value.metadata?.phone_number_id;
      for (const m of value.messages ?? []) {
        if (!phoneNumberId) continue;
        const seconds = Number(m.timestamp);
        out.messages.push({
          phoneNumberId, from: m.from, id: m.id,
          body: m.text?.body ?? `[${m.type ?? "unsupported"} message]`,
          at: Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : new Date(),
        });
      }
      for (const s of value.statuses ?? []) {
        if (s.status !== "sent" && s.status !== "delivered" && s.status !== "read" && s.status !== "failed") continue;
        const e = s.errors?.[0];
        out.statuses.push({ id: s.id, status: s.status, error: s.status === "failed" ? (e?.title ?? e?.message ?? (e?.code ? `Error ${e.code}` : "Delivery failed")).slice(0, 200) : undefined });
      }
    }
  }
  return out;
}
