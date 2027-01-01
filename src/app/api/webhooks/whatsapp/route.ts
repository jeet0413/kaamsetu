import { normaliseIndianMobile } from "@/features/business/validation";
import { REPLIES, type ReplyCode } from "@/features/messaging/templates";
import { verifyHandshake, verifySignature } from "@/features/messaging/signature";
import { canSendFreeForm } from "@/features/messaging/window";
import { cloudConfig, parseWebhook, sendText, type InboundEvent } from "@/features/messaging/whatsapp";
import { rateLimit } from "@/lib/rate-limit";
import { adminClient } from "@/server/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const text = (body: string, status: number) => new Response(body, { status, headers: { "Content-Type": "text/plain" } });

/** Meta calls this once when the webhook is set up in its dashboard. */
export async function GET(request: Request) {
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (!token) return text("Not configured", 503);
  const challenge = verifyHandshake(new URL(request.url).searchParams, token);
  return challenge === null ? text("Forbidden", 403) : text(challenge, 200);
}

const REPLY_FOR = { opt_in_ack: "reply_opt_in_ack", opt_out_ack: "reply_opt_out_ack", unknown_number: "reply_unknown_number" } as const satisfies Record<string, ReplyCode>;

type Ingested = { business_id: string; inbound_id: string; customer_id: string | null; kind: string; duplicate: boolean; action: keyof typeof REPLY_FOR | null };

export async function POST(request: Request) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  const admin = adminClient();
  if (!secret || !admin) return text("Not configured", 503);

  // A brake against floods, applied before any work. Meta retries a 429 later. Counters are per server instance.
  const limit = rateLimit("whatsapp-webhook", 1200, 60_000);
  if (!limit.ok) return new Response("Slow down", { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });

  // The signature covers the exact bytes received, so check it before parsing anything.
  const raw = await request.text();
  if (!verifySignature(raw, request.headers.get("x-hub-signature-256"), secret)) return text("Invalid signature", 401);

  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return text("Bad request", 400); }
  const { messages, statuses } = parseWebhook(payload);

  try {
    for (const s of statuses) {
      const { error } = await admin.rpc("record_message_status", { p_provider: "whatsapp_cloud", p_provider_message_id: s.id, p_status: s.status, p_error: s.error });
      if (error) throw error;
    }
    for (const m of messages) {
      const from = normaliseIndianMobile(m.from) ?? `+${m.from.replace(/\D/g, "")}`;
      const { data, error } = await admin.rpc("ingest_whatsapp_message", {
        p_phone_number_id: m.phoneNumberId, p_pid: m.id, p_from: from, p_body: m.body, p_received: m.at.toISOString(),
      });
      if (error) throw error;
      const row = (data as Ingested[] | null)?.[0];
      if (row && !row.duplicate && row.action) await autoReply(admin, m, from, row).catch(() => console.error("auto reply failed"));
    }
  } catch {
    // A failure here is on our side: answer 500 so Meta sends the same update again. Repeats are harmless.
    console.error("whatsapp webhook processing failed");
    return text("Error", 500);
  }
  return text("ok", 200);
}

async function autoReply(admin: NonNullable<ReturnType<typeof adminClient>>, m: InboundEvent, from: string, row: Ingested) {
  const cfg = cloudConfig();
  // Free-form text is only allowed within 24 hours of the customer's message. A late retry gets no reply.
  if (!cfg || !row.action || !canSendFreeForm(m.at, new Date()) || !/^\+91[6-9]\d{9}$/.test(from)) return;
  const template = REPLY_FOR[row.action];
  const body = REPLIES[template];
  const { data: replyId } = await admin.rpc("record_auto_reply", {
    p_business_id: row.business_id, p_customer_id: row.customer_id, p_to: from, p_template: template, p_body: body, p_related_id: row.inbound_id,
  });
  if (!replyId) return;
  const result = await sendText(cfg, m.phoneNumberId, from, body);
  await admin.rpc("finish_auto_reply", result.ok
    ? { p_id: replyId, p_status: "sent", p_provider_message_id: result.id }
    : { p_id: replyId, p_status: "failed", p_provider_message_id: null, p_error: result.error });
}
