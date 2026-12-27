import { describe, expect, it, vi } from "vitest";
import { REPLIES, TEMPLATES, cleanVariable, metaTemplateName, renderTemplate, type TemplateCode } from "@/features/messaging/templates";
import { canSendFreeForm, windowClosesAt, WINDOW_MS } from "@/features/messaging/window";
import { signBody, verifyHandshake, verifySignature } from "@/features/messaging/signature";
import { cloudConfig, parseWebhook, sendTemplate, sendText } from "@/features/messaging/whatsapp";

describe("templates", () => {
  const codes = Object.keys(TEMPLATES) as TemplateCode[];
  it.each(codes)("%s renders with its example values and fits WhatsApp's limits", (code) => {
    const { body, params } = renderTemplate(code, TEMPLATES[code].example);
    expect(body).not.toMatch(/\{\{/);
    expect(body.length).toBeLessThanOrEqual(1024);
    expect(params).toHaveLength(TEMPLATES[code].example.length);
    expect(metaTemplateName(code)).toMatch(/^kaamsetu_[a-z_]+$/);
  });
  it("every business-started message tells the customer how to stop", () => {
    for (const code of codes) expect(TEMPLATES[code].text).toMatch(/Reply STOP/);
  });
  it("puts each value in its numbered slot, including a repeated one", () => {
    expect(renderTemplate("invoice_ready_no_upi", ["A", "INV/1", "Shop", "10.00"]).body).toBe(
      "Hello A, invoice INV/1 from Shop is ready. Amount due: Rs 10.00. Please pay Shop directly. Reply STOP to stop messages.",
    );
  });
  it("refuses the wrong number of values or an empty one", () => {
    expect(() => renderTemplate("payment_reminder", ["Shop", "INV/1"])).toThrow(/needs 3 values/);
    expect(() => renderTemplate("payment_reminder", ["Shop", "INV/1", "   "])).toThrow(/empty value/);
  });
  it("cleans values the way WhatsApp requires", () => {
    expect(cleanVariable("Line one\nLine\ttwo   three")).toBe("Line one Line two three");
    expect(cleanVariable("x".repeat(300))).toHaveLength(120);
    expect(renderTemplate("job_completed", ["A\nB", "KS-1", "Shop"]).params[0]).toBe("A B");
  });
  it("keeps automatic replies short and plain", () => {
    for (const text of Object.values(REPLIES)) expect(text.length).toBeLessThan(300);
  });
});

describe("24 hour window", () => {
  const last = new Date("2027-01-10T10:00:00Z");
  const at = (ms: number) => new Date(last.getTime() + ms);
  it("is open right after the customer writes and closed with no message at all", () => {
    expect(canSendFreeForm(last, at(0))).toBe(true);
    expect(canSendFreeForm(null, last)).toBe(false);
  });
  it("closes at exactly 24 hours", () => {
    expect(canSendFreeForm(last, at(WINDOW_MS - 1))).toBe(true);
    expect(canSendFreeForm(last, at(WINDOW_MS))).toBe(false);
    expect(canSendFreeForm(last, at(WINDOW_MS + 1))).toBe(false);
    expect(windowClosesAt(last).toISOString()).toBe("2027-01-11T10:00:00.000Z");
  });
  it("does not trust a message dated in the future", () => {
    expect(canSendFreeForm(at(60_000), last)).toBe(false);
  });
  it("is restarted by a newer message", () => {
    const newer = at(23 * 3_600_000);
    expect(canSendFreeForm(last, at(25 * 3_600_000))).toBe(false);
    expect(canSendFreeForm(newer, at(25 * 3_600_000))).toBe(true);
  });
});

describe("webhook signature", () => {
  const secret = "app-secret-value";
  const body = '{"entry":[{"changes":[]}]}';
  it("accepts the signature of the exact body", () => {
    expect(verifySignature(body, signBody(body, secret), secret)).toBe(true);
  });
  it("matches a known HMAC-SHA256 value", () => {
    expect(signBody("hello", "key")).toBe("sha256=9307b3b915efb5171ff14d8cb55fbcc798c6c0ef1456d66ded1a6aa723a58b7b");
  });
  it("rejects a changed body, a wrong secret and a missing or malformed header", () => {
    expect(verifySignature(body + " ", signBody(body, secret), secret)).toBe(false);
    expect(verifySignature(body, signBody(body, "other"), secret)).toBe(false);
    expect(verifySignature(body, null, secret)).toBe(false);
    expect(verifySignature(body, "", secret)).toBe(false);
    expect(verifySignature(body, "sha256=abc", secret)).toBe(false);
    expect(verifySignature(body, signBody(body, secret).replace("sha256=", "sha1="), secret)).toBe(false);
    expect(verifySignature(body, signBody(body, secret), "")).toBe(false);
  });
  it("answers Meta's setup handshake only with the right token", () => {
    const q = (o: Record<string, string>) => new URLSearchParams(o);
    expect(verifyHandshake(q({ "hub.mode": "subscribe", "hub.verify_token": "tok", "hub.challenge": "12345" }), "tok")).toBe("12345");
    expect(verifyHandshake(q({ "hub.mode": "subscribe", "hub.verify_token": "bad", "hub.challenge": "12345" }), "tok")).toBeNull();
    expect(verifyHandshake(q({ "hub.mode": "unsubscribe", "hub.verify_token": "tok", "hub.challenge": "1" }), "tok")).toBeNull();
    expect(verifyHandshake(q({ "hub.mode": "subscribe", "hub.challenge": "1" }), "tok")).toBeNull();
    expect(verifyHandshake(q({ "hub.mode": "subscribe", "hub.verify_token": "", "hub.challenge": "1" }), "")).toBeNull();
  });
});

describe("webhook payloads", () => {
  const wrap = (value: unknown) => ({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value }] }] });
  it("reads an incoming text message", () => {
    const { messages, statuses } = parseWebhook(wrap({
      metadata: { phone_number_id: "109876543210" },
      messages: [{ id: "wamid.1", from: "919810012345", timestamp: "1798000000", type: "text", text: { body: "Hello" } }],
    }));
    expect(statuses).toEqual([]);
    expect(messages).toEqual([{ phoneNumberId: "109876543210", from: "919810012345", id: "wamid.1", body: "Hello", at: new Date(1798000000 * 1000) }]);
  });
  it("describes a message that is not text instead of dropping it", () => {
    expect(parseWebhook(wrap({ metadata: { phone_number_id: "1" }, messages: [{ id: "w", from: "91", type: "image" }] })).messages[0]!.body).toBe("[image message]");
  });
  it("reads every update in a batch, with the failure reason", () => {
    const { statuses } = parseWebhook(wrap({
      metadata: { phone_number_id: "1" },
      statuses: [
        { id: "a", status: "sent" }, { id: "a", status: "delivered" }, { id: "a", status: "read" },
        { id: "b", status: "failed", errors: [{ code: 131026, title: "Message undeliverable" }] },
        { id: "c", status: "deleted" },
      ],
    }));
    expect(statuses).toEqual([
      { id: "a", status: "sent" }, { id: "a", status: "delivered" }, { id: "a", status: "read" },
      { id: "b", status: "failed", error: "Message undeliverable" },
    ].map((s) => ({ error: undefined, ...s })));
  });
  it("ignores anything it does not understand", () => {
    for (const junk of [null, 5, "x", {}, { entry: "no" }, wrap(undefined), wrap({ messages: [{ id: "w", from: "91" }] })]) {
      expect(parseWebhook(junk)).toEqual({ messages: [], statuses: [] });
    }
  });
});

describe("WhatsApp requests", () => {
  const cfg = { token: "SECRET-TOKEN", version: "v24.0", language: "en" };
  const reply = (status: number, json: unknown) => vi.fn(async () => new Response(JSON.stringify(json), { status }));
  it("is off without a token", () => {
    expect(cloudConfig({} as NodeJS.ProcessEnv)).toBeNull();
    expect(cloudConfig({ WHATSAPP_ACCESS_TOKEN: "t" } as unknown as NodeJS.ProcessEnv)).toEqual({ token: "t", version: "v24.0", language: "en" });
  });
  it("sends a template the way the Cloud API expects", async () => {
    const f = reply(200, { messages: [{ id: "wamid.XYZ" }] });
    const result = await sendTemplate(cfg, "109876543210", "+919810012345", "kaamsetu_job_completed", ["Asha", "KS-1", "Shop"], f as unknown as typeof fetch);
    expect(result).toEqual({ ok: true, id: "wamid.XYZ" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://graph.facebook.com/v24.0/109876543210/messages");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer SECRET-TOKEN");
    expect(JSON.parse(init.body as string)).toEqual({
      messaging_product: "whatsapp", to: "919810012345", type: "template",
      template: { name: "kaamsetu_job_completed", language: { code: "en" }, components: [{ type: "body", parameters: [{ type: "text", text: "Asha" }, { type: "text", text: "KS-1" }, { type: "text", text: "Shop" }] }] },
    });
  });
  it("sends plain text for a reply", async () => {
    const f = reply(200, { messages: [{ id: "wamid.T" }] });
    await sendText(cfg, "1", "+919810012345", "Hi", f as unknown as typeof fetch);
    expect(JSON.parse(((f.mock.calls[0] as unknown as [string, RequestInit])[1]).body as string)).toMatchObject({ type: "text", text: { body: "Hi" }, to: "919810012345" });
  });
  it("reports WhatsApp's own error without leaking the token", async () => {
    const r = await sendText(cfg, "1", "+919810012345", "Hi", reply(400, { error: { message: "Template not approved", code: 132001 } }) as unknown as typeof fetch);
    expect(r).toEqual({ ok: false, error: "Template not approved" });
    expect(JSON.stringify(r)).not.toContain("SECRET-TOKEN");
  });
  it("treats a success with no message id, an odd body and a network failure as failures", async () => {
    expect(await sendText(cfg, "1", "+919810012345", "Hi", reply(200, {}) as unknown as typeof fetch)).toMatchObject({ ok: false });
    expect(await sendText(cfg, "1", "+919810012345", "Hi", vi.fn(async () => new Response("<html>", { status: 502 })) as unknown as typeof fetch)).toEqual({ ok: false, error: "WhatsApp returned status 502" });
    expect(await sendText(cfg, "1", "+919810012345", "Hi", vi.fn(async () => { throw new Error("boom SECRET-TOKEN"); }) as unknown as typeof fetch)).toEqual({ ok: false, error: "Could not reach WhatsApp" });
  });
});
