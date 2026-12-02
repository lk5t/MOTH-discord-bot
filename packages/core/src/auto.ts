/**
 * Detectors behind MOTH's automations. Pure — no DB or Discord — so they're testable.
 */

// ───────── Secrets people paste by accident ─────────

const SECRET_PATTERNS: { name: string; re: RegExp }[] = [
  { name: "Discord bot token", re: /\b[MNO][A-Za-z\d_-]{23,25}\.[A-Za-z\d_-]{6}\.[A-Za-z\d_-]{27,40}\b/ },
  { name: "GitHub token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,90}\b/ },
  { name: "OpenAI / Anthropic key", re: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}\b/ },
  { name: "AWS access key", re: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/ },
  { name: "Stripe secret key", re: /\b[rs]k_live_[A-Za-z0-9]{20,}\b/ },
  { name: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "Slack token", re: /\bxox[abpors]-[A-Za-z0-9-]{10,}\b/ },
  { name: "Discord webhook", re: /https?:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{50,}/ },
  { name: "private key", re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
];
export function detectSecrets(text: string): string[] {
  return [...new Set(SECRET_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.name))];
}

// ───────── Links ─────────

export const IP_LOGGERS = new Set(["grabify.link", "iplogger.org", "iplogger.com", "iplogger.ru", "2no.co", "yip.su", "blasze.com", "blasze.tk", "ps3cfw.com", "headshot.monster", "gamingfun.me", "stopify.co", "freegiftcards.co", "joinmy.site", "curiouscat.club", "catsnthings.fun", "catsnthing.com", "screenshare.pics", "myprivate.pics", "noodshare.pics", "trulove.guru", "dateing.club", "otherhalf.life", "shrekis.life", "datasig.io", "datauth.io", "lovebird.guru", "headshot.monster", "gaming-at-my.best", "progaming.monster", "yourmy.monster", "imageshare.best", "screenshot.best", "gamingfun.me", "leancoding.co", "quickmessage.us", "spottyfly.com", "spötify.com", "bvog.com", "iplis.ru", "02ip.ru", "ezstat.ru"]);
export const SHORTENERS = new Set(["bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "cutt.ly", "rb.gy", "shorturl.at", "ow.ly", "buff.ly", "rebrand.ly", "t.ly", "tiny.cc", "s.id", "v.gd", "shorte.st", "adf.ly", "bl.ink", "short.io", "lnkd.in", "qr.ae", "surl.li", "clck.ru", "u.to"]);

export function urlsIn(text: string): URL[] {
  const out: URL[] = [];
  for (const m of text.matchAll(/https?:\/\/[^\s<>()\]]+/gi)) { try { out.push(new URL(m[0].replace(/[.,!?;:'"]+$/, ""))); } catch { /* not a URL */ } }
  return out;
}
const host = (u: URL) => u.hostname.toLowerCase().replace(/^www\./, "");
export const ipLoggerIn = (text: string) => urlsIn(text).find((u) => IP_LOGGERS.has(host(u)))?.hostname ?? null;
export const shortLinksIn = (text: string) => urlsIn(text).filter((u) => SHORTENERS.has(host(u))).slice(0, 3);

/** Social links that don't embed properly → versions that do. */
const FIXERS: [RegExp, string][] = [
  [/^(?:mobile\.)?(?:twitter|x)\.com$/, "fxtwitter.com"],
  [/^(?:www\.)?instagram\.com$/, "ddinstagram.com"],
  [/^(?:www\.|vm\.|vt\.)?tiktok\.com$/, "vxtiktok.com"],
  [/^(?:www\.|old\.|new\.)?reddit\.com$/, "rxddit.com"],
  [/^(?:www\.)?bsky\.app$/, "bskx.app"],
];
export function fixSocialLinks(text: string): string[] {
  const out: string[] = [];
  for (const u of urlsIn(text)) {
    if (/^\|\|/.test(text) || text.includes(`<${u.href}>`)) continue; // spoilered / embed-suppressed on purpose
    const h = u.hostname.toLowerCase();
    const f = FIXERS.find(([re]) => re.test(h));
    if (f && u.pathname.length > 1) { const v = new URL(u.href); v.hostname = f[1]; out.push(v.href); }
  }
  return [...new Set(out)].slice(0, 3);
}

/** discord.com/channels/<guild>/<channel>/<message> links. */
export function messageLinksIn(text: string): { guildId: string; channelId: string; messageId: string }[] {
  const out: { guildId: string; channelId: string; messageId: string }[] = [];
  for (const m of text.matchAll(/https?:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/channels\/(\d{15,22})\/(\d{15,22})\/(\d{15,22})/g)) out.push({ guildId: m[1], channelId: m[2], messageId: m[3] });
  return out.slice(0, 3);
}

// ───────── Names ─────────

const CONFUSABLE: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s", "!": "i", "|": "l" };
/** Lower-case, accent-free, look-alike-folded version of a name for comparisons. */
export function foldName(name: string): string {
  return name.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[0134578@$!|]/g, (c) => CONFUSABLE[c] ?? c).replace(/[^a-z]/g, "");
}

export function similarity(a: string, b: string): number {
  if (!a.length || !b.length) return 0;
  if (a === b) return 1;
  const d: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const tmp = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = tmp; }
  }
  return 1 - d[b.length] / Math.max(a.length, b.length);
}

/** Why a display name needs cleaning (or null): unreadable, zalgo, invite links, nothing but symbols. */
export function badName(name: string, blocked: string[] = []): string | null {
  if (/discord(?:\.gg|app\.com\/invite|\.com\/invite)\/|https?:\/\//i.test(name)) return "contains a link";
  if ((name.match(/[̀-ͯ҉]/g)?.length ?? 0) >= 3) return "zalgo text";
  const readable = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}]/gu, "");
  if (readable.length < 2) return "unreadable";
  const f = foldName(name);
  const hit = blocked.map((w) => foldName(w)).find((w) => w.length >= 3 && f.includes(w));
  if (hit) return "blocked word";
  return null;
}

// ───────── Messages ─────────

/** Normalises a message for copy-paste comparisons. */
export const fingerprint = (text: string) => text.toLowerCase().replace(/<@!?&?\d+>/g, "@").replace(/https?:\/\/\S+/g, (u) => u.split("/").slice(0, 3).join("/")).replace(/\s+/g, " ").trim();

/** The member says their problem is sorted. */
export const soundsSolved = (text: string) => /\b(solved|fixed( it)?|it works( now)?|works now|that worked|resolved|figured it out|nvm i got it|all good now)\b/i.test(text) && text.length < 300;

/** Ticket priority from what the member wrote. */
export function priorityFor(text: string): "urgent" | "high" | null {
  const t = text.toLowerCase();
  if (/\b(hacked|compromised|stolen|scam(med)?|charged twice|chargeback|fraud|got raided|nuked|leak(ed)?|doxx?(ed|ing)?|threat(s|en)?)\b/.test(t)) return "urgent";
  if (/\b(refund|payment|paid|purchase|didn'?t (get|receive)|not received|billing|charged|banned|can'?t (log ?in|access)|lost (my )?(account|items?|rank))\b/.test(t)) return "high";
  return null;
}
