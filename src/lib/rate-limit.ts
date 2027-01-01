/**
 * A small fixed-window limiter kept in memory. It protects one server instance only; with several instances each
 * has its own counters, so treat it as a brake against loops and abuse, not as an exact quota.
 */
const windows = new Map<string, { start: number; count: number }>();

export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): { ok: boolean; retryAfterSeconds: number } {
  if (windows.size > 5000) for (const [k, w] of windows) if (now - w.start >= windowMs) windows.delete(k);
  const w = windows.get(key);
  if (!w || now - w.start >= windowMs) {
    windows.set(key, { start: now, count: 1 });
    return { ok: true, retryAfterSeconds: 0 };
  }
  w.count += 1;
  return w.count <= limit ? { ok: true, retryAfterSeconds: 0 } : { ok: false, retryAfterSeconds: Math.ceil((w.start + windowMs - now) / 1000) };
}

export function resetRateLimits() {
  windows.clear();
}
