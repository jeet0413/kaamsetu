export const CHANNELS = { whatsapp: "WhatsApp", sms: "SMS", email: "Email" } as const;
export const PURPOSES = { service: "Service updates", marketing: "Offers and marketing" } as const;

/** Events must be newest first. Anything never recorded is not consent. */
export function currentConsent<T extends { channel: string; purpose: string; granted: boolean }>(events: T[]): Map<string, T> {
  const latest = new Map<string, T>();
  for (const event of events) {
    const key = `${event.channel}:${event.purpose}`;
    if (!latest.has(key)) latest.set(key, event);
  }
  return latest;
}
