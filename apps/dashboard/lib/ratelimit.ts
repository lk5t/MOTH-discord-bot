import "server-only";
import { ApiError } from "./api";

/** Simple in-memory sliding-window limiter (one dashboard process). */
const hits = new Map<string, number[]>();
export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) { hits.set(key, list); return false; }
  list.push(now); hits.set(key, list);
  if (hits.size > 20_000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k);
  return true;
}
export function enforceRate(key: string, max: number, windowMs: number) {
  if (!rateLimit(key, max, windowMs)) throw new ApiError(429, "Slow down a little — too many requests. Try again in a minute.");
}
export const clientIp = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
