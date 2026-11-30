/**
 * Scam & impersonation detection (pure, testable). The bot feeds it a public
 * phishing-domain list; everything else is local heuristics.
 */

/** Real domains that must never be flagged. */
const OFFICIAL = new Set([
  "discord.com", "discord.gg", "discordapp.com", "discordapp.net", "discord.media", "discord.new", "discord.gift", "discordstatus.com", "dis.gd",
  "steamcommunity.com", "steampowered.com", "steamstatic.com", "store.steampowered.com", "help.steampowered.com",
  "roblox.com", "epicgames.com", "fortnite.com", "minecraft.net", "mojang.com", "riotgames.com", "valorant.com", "twitch.tv", "youtube.com", "youtu.be",
  "github.com", "tenor.com", "giphy.com", "imgur.com", "x.com", "twitter.com", "reddit.com", "spotify.com", "paypal.com",
]);
/** Brands scammers imitate: the second-level label we compare against. */
const BRANDS = ["discord", "discordapp", "discordgift", "discordnitro", "steamcommunity", "steampowered", "roblox", "epicgames", "paypal"];
const RISKY_TLDS = /\.(gift|ru|xyz|top|click|link|icu|cfd|sbs|monster|live|site|online|shop|store|fun|pw|tk|ml|ga|cf|gq)$/i;

const URL_RE = /\bhttps?:\/\/([^\s/<>"')]+)/gi;
const BARE_RE = /\b((?:[a-z0-9-]+\.)+(?:gift|com|gg|ru|xyz|top|click|link|icu|cfd|sbs|monster|live|site|online|shop|store|fun|net|org|pw|tk|ml|ga|cf|gq))\b/gi;

export function extractDomains(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(URL_RE)) out.add(m[1].toLowerCase().replace(/^www\./, "").replace(/:\d+$/, "").replace(/\.$/, ""));
  for (const m of text.matchAll(BARE_RE)) out.add(m[1].toLowerCase().replace(/^www\./, ""));
  return [...out];
}

function damerau(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const cost = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}

/** Look-alike letters scammers swap in (dlscord, d1scord, discorcl, steamcommunlty…). */
const unconfuse = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/rn/g, "m").replace(/cl/g, "d").replace(/vv/g, "w").replace(/[1l|!]/g, "i").replace(/0/g, "o").replace(/3/g, "e").replace(/5/g, "s").replace(/@/g, "a");

const isOfficial = (domain: string) => OFFICIAL.has(domain) || [...OFFICIAL].some((o) => domain.endsWith(`.${o}`));

/** Domain imitates a known brand without being it. Returns the brand or null. */
export function lookalikeOf(domain: string): string | null {
  if (isOfficial(domain)) return null;
  const labels = domain.split(".");
  if (labels.length < 2) return null;
  const sld = labels.slice(0, -1).join("").replace(/-/g, "");
  if (domain.startsWith("xn--") || labels.some((l) => l.startsWith("xn--"))) return "an internationalised look-alike domain";
  const plain = unconfuse(sld);
  for (const brand of BRANDS) {
    const b = unconfuse(brand);
    if (plain === b && !isOfficial(domain)) return brand; // discord.ru, steamcommunity.xyz
    if (plain.length >= 5 && damerau(plain, b) <= (b.length > 8 ? 2 : 1)) return brand;
    // brand glued to bait words: discord-nitro-free, steamcommunity-gift
    if (plain.includes(b) && b.length >= 6 && /(nitro|gift|free|airdrop|promo|claim|reward|login|verify|support)/.test(plain)) return brand;
  }
  return null;
}

const BAIT = [/free\s+(discord\s+)?nitro/i, /nitro\s+(for\s+)?free/i, /steam\s+(gift|giveaway|free)/i, /\bairdrop\b/i, /claim\s+(your|ur)\s+(gift|reward|nitro|prize)/i, /i'?m\s+(leaving|quitting)\s+(cs|csgo|cs2|steam).*(skins|inventory)/i, /(gift|free)\s+(skins|robux|v-?bucks)/i, /(accidentally|mistakenly)\s+reported/i];

export interface ScamVerdict { level: "scam" | "suspicious"; reasons: string[]; domains: string[] }

/**
 * `listed` = known phishing domains. Mass-mention + link and bait + risky TLD
 * count as scams; bait or risky links alone from low-trust members are suspicious.
 */
export function detectScam(text: string, listed: { has(d: string): boolean }, opts: { lowTrust?: boolean } = {}): ScamVerdict | null {
  const domains = extractDomains(text);
  const reasons: string[] = [];
  const bad = domains.filter((d) => !isOfficial(d) && (listed.has(d) || listed.has(d.split(".").slice(-2).join("."))));
  if (bad.length) reasons.push(`known scam site: ${bad.join(", ")}`);
  for (const d of domains) { const b = lookalikeOf(d); if (b) reasons.push(`${d} imitates ${b}`); }
  if (reasons.length) return { level: "scam", reasons, domains };
  const bait = BAIT.find((re) => re.test(text));
  const unofficialLinks = domains.filter((d) => !isOfficial(d));
  const massPing = /@everyone|@here/.test(text);
  if (bait && unofficialLinks.length) return { level: "scam", reasons: [`scam wording (“${text.match(bait)![0]}”) with a link`], domains };
  if (massPing && unofficialLinks.some((d) => RISKY_TLDS.test(d))) return { level: "scam", reasons: ["@everyone with a suspicious link"], domains };
  if (opts.lowTrust && (bait || unofficialLinks.some((d) => RISKY_TLDS.test(d)))) return { level: "suspicious", reasons: [bait ? "scam-style wording from a new account" : "unusual link from a new account"], domains };
  return null;
}

const nameKey = (s: string) => unconfuse(s).replace(/[^a-z0-9]/g, "");

/**
 * Does `name` impersonate staff? `staffNames` = display/usernames of staff and
 * bots. Exact copies, near-copies and "official"-style names count.
 */
export function impersonates(name: string, staffNames: string[]): string | null {
  const k = nameKey(name);
  if (k.length < 3) return null;
  for (const s of staffNames) {
    const sk = nameKey(s);
    if (sk.length < 3) continue;
    if (k === sk || (sk.length >= 5 && damerau(k, sk) <= 1)) return `looks like staff member “${s}”`;
  }
  if (/\b(admin|administrator|moderator|mod team|staff|support team|official|discord (team|support|staff)|trust ?(and|&) ?safety)\b/i.test(name)) return "uses a staff-style name";
  return null;
}
