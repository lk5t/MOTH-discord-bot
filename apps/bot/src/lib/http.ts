import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Fetches a user-supplied URL safely: http(s) only, never private/internal
 * addresses (the bot shares a network with the database), redirects checked
 * hop by hop, size and time limited.
 */

const PRIVATE_V4 = /^(0\.|10\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|22[4-9]\.|2[3-5]\d\.)/;
const isPrivate = (ip: string) => (isIP(ip) === 6 ? /^(::1?$|fc|fd|fe80|::ffff:(10|127|192\.168|172\.(1[6-9]|2\d|3[01]))\.)/i.test(ip) : PRIVATE_V4.test(ip));

async function assertPublic(url: URL) {
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Only http(s) links are allowed");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host.includes(".") || /\.(local|internal|localhost)$/i.test(host)) throw new Error("That host isn't allowed");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivate(a.address))) throw new Error("That host isn't allowed");
}

export async function safeFetch(input: string, opts: { maxBytes?: number; timeoutMs?: number; accept?: string } = {}): Promise<{ status: number; text: string; url: string }> {
  let url = new URL(input);
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 12_000);
  for (let hop = 0; hop < 4; hop++) {
    await assertPublic(url);
    const res = await fetch(url, { redirect: "manual", signal, headers: { "user-agent": "linux:moth-discord-bot:1.0 (self-hosted)", accept: opts.accept ?? "application/rss+xml, application/atom+xml, application/xml, application/json, text/xml, */*" } });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) { url = new URL(res.headers.get("location")!, url); continue; }
    const max = opts.maxBytes ?? 2_000_000;
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = []; let size = 0;
    if (reader) for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) { await reader.cancel(); throw new Error("Response too large"); }
      chunks.push(value);
    }
    return { status: res.status, text: Buffer.concat(chunks).toString("utf8"), url: url.toString() };
  }
  throw new Error("Too many redirects");
}

/** Follows a link's redirects (public hosts only) and returns where it ends up, without downloading the page. */
export async function finalDestination(input: string, timeoutMs = 6000): Promise<string> {
  let url = new URL(input);
  const signal = AbortSignal.timeout(timeoutMs);
  for (let hop = 0; hop < 6; hop++) {
    await assertPublic(url);
    const res = await fetch(url, { method: "GET", redirect: "manual", signal, headers: { "user-agent": "Mozilla/5.0 (compatible; moth-link-check)" } });
    await res.body?.cancel().catch(() => undefined);
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) { url = new URL(loc, url); continue; }
    return url.href;
  }
  return url.href;
}
