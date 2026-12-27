import { createHmac, timingSafeEqual } from "node:crypto";

/** Meta signs the raw request body with the app secret: `X-Hub-Signature-256: sha256=<hex>`. */
export function verifySignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !appSecret) return false;
  const match = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
  if (!match) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  const given = Buffer.from(match[1]!, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function signBody(rawBody: string, appSecret: string): string {
  return `sha256=${createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex")}`;
}

/** The GET handshake when the webhook is set up in Meta's dashboard. Returns the text to echo, or null. */
export function verifyHandshake(params: URLSearchParams, verifyToken: string): string | null {
  if (!verifyToken || params.get("hub.mode") !== "subscribe") return null;
  const given = Buffer.from(params.get("hub.verify_token") ?? "");
  const wanted = Buffer.from(verifyToken);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;
  return params.get("hub.challenge");
}
