/**
 * WhatsApp's customer service window: free-form messages are allowed for 24 hours after the customer's latest
 * message, and each new message restarts the 24 hours. Outside it only approved templates may be sent.
 * (The PRD words this the other way round. See docs/technical-decisions.md.)
 */
export const WINDOW_MS = 24 * 60 * 60 * 1000;

export function windowClosesAt(lastInbound: Date): Date {
  return new Date(lastInbound.getTime() + WINDOW_MS);
}

export function canSendFreeForm(lastInbound: Date | null, now: Date): boolean {
  if (!lastInbound) return false;
  const age = now.getTime() - lastInbound.getTime();
  return age >= 0 && age < WINDOW_MS;
}
