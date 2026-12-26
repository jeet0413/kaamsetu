/** The only place sign-in may send someone, besides the defaults: an invitation on this site. */
export function invitePath(value: unknown): string | null {
  return typeof value === "string" && /^\/invite\/[a-f0-9]{64}$/.test(value) ? value : null;
}
