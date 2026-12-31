import type { NextRequest } from "next/server";

type Bucket = {
  count: number;
  resetAt: number;
};

const MAX_ENTRIES = 10_000;

const globalStore = globalThis as typeof globalThis & {
  __we2RateLimits?: Map<string, Bucket>;
  __we2RateSweepAt?: number;
};

const store = (globalStore.__we2RateLimits ??= new Map<string, Bucket>());

function sweepExpired(now: number) {
  const lastSweep = globalStore.__we2RateSweepAt ?? 0;
  if (now - lastSweep < 60_000 && store.size < MAX_ENTRIES) return;
  globalStore.__we2RateSweepAt = now;
  store.forEach((bucket, key) => {
    if (bucket.resetAt <= now) store.delete(key);
  });
  while (store.size >= MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (!oldest) break;
    store.delete(oldest);
  }
}

export function clientIp(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "local";
}

export function consumeRateLimit(key: string, limit: number, windowMs = 60_000): boolean {
  const now = Date.now();
  sweepExpired(now);
  const existing = store.get(key);
  if (!existing || existing.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= limit) return false;
  existing.count += 1;
  return true;
}

export function clearRateLimit(key: string) {
  store.delete(key);
}
