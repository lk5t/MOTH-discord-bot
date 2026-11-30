/**
 * Tiny RSS 2.0 / Atom reader (YouTube, Reddit, GitHub releases, blogs, patch
 * notes pages…). Dependency-free and tolerant of messy feeds.
 */

export interface FeedItem { id: string; title: string; url: string; summary: string; image?: string; date?: string; author?: string }
export type FeedKind = "steam" | "youtube" | "reddit" | "github" | "rss";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", hellip: "…", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
    if (e[0] === "#") { const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const unCdata = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");

/** HTML/BBCode → short plain text. */
export function plainText(html: string, max = 350): string {
  let src = unCdata(html);
  if (/&lt;\/?[a-z]/i.test(src)) src = decodeEntities(src); // Atom content type="html" is escaped
  const t = decodeEntities(src
    .replace(/<br\s*\/?>|<\/p>|<\/li>|<\/h\d>|<\/div>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/\[\/\*\]/g, "")
    .replace(/\[\*\]/g, "\n• ")
    .replace(/\[\/(?:p|h\d|list|olist|quote|code)\]/gi, "\n")
    .replace(/\[\/?(?:b|i|u|h\d|list|url[^\]]*|img[^\]]*|p|olist|code|quote|strike|spoiler|noparse|hr|table|tr|td|th)\]/gi, "")
    .replace(/\\(?=\S)/g, ""))
    .replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{2,}/g, "\n").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

function tag(block: string, name: string): string | undefined {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(block);
  return m ? unCdata(m[1]).trim() : undefined;
}
function attr(block: string, name: string, attribute: string, where?: RegExp): string | undefined {
  const re = new RegExp(`<${name}\\b([^>]*)/?>`, "gi");
  for (const m of block.matchAll(re)) {
    if (where && !where.test(m[1])) continue;
    const a = new RegExp(`${attribute}\\s*=\\s*["']([^"']+)["']`, "i").exec(m[1]);
    if (a) return decodeEntities(a[1]);
  }
  return undefined;
}
const firstImg = (html: string) => /<img[^>]+src=["']([^"']+)["']/i.exec(decodeEntities(unCdata(html)))?.[1];

export function parseFeed(xml: string): { title: string; items: FeedItem[] } {
  const isAtom = /<feed[\s>]/i.test(xml) && !/<rss[\s>]/i.test(xml);
  const head = xml.slice(0, xml.search(isAtom ? /<entry[\s>]/i : /<item[\s>]/i) >>> 0 || xml.length);
  const title = plainText(tag(head, "title") ?? "", 100);
  const blocks = [...xml.matchAll(isAtom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi)].map((m) => m[0]);
  const items = blocks.map((b): FeedItem => {
    const t = plainText(tag(b, "title") ?? "Untitled", 250);
    const url = isAtom ? attr(b, "link", "href", /rel=["']alternate["']/i) ?? attr(b, "link", "href") ?? "" : decodeEntities(tag(b, "link") ?? "") || attr(b, "link", "href") || "";
    const body = tag(b, "media:description") ?? tag(b, "content") ?? tag(b, "content:encoded") ?? tag(b, "description") ?? tag(b, "summary") ?? "";
    const image = attr(b, "media:thumbnail", "url") ?? attr(b, "media:content", "url", /medium=["']image|type=["']image/i) ?? attr(b, "enclosure", "url", /type=["']image/i) ?? firstImg(body);
    const id = tag(b, "yt:videoId") ?? tag(b, "id") ?? tag(b, "guid") ?? url ?? t;
    return { id: id.trim(), title: t, url: url.trim(), summary: plainText(body), image, date: tag(b, "published") ?? tag(b, "updated") ?? tag(b, "pubDate"), author: plainText(tag(b, "name") ?? tag(b, "dc:creator") ?? tag(b, "author") ?? "", 80) || undefined };
  }).filter((i) => i.id);
  return { title, items };
}

/** Turns what an admin pasted into a feed kind + source + fetch URL. */
export function normaliseFeedSource(kind: FeedKind, input: string): { source: string; url: string } {
  const v = input.trim();
  switch (kind) {
    case "steam": {
      const id = /store\.steampowered\.com\/app\/(\d+)/.exec(v)?.[1] ?? /^\d+$/.exec(v)?.[0];
      if (!id) throw new Error("Use a Steam store link or app id (e.g. https://store.steampowered.com/app/730).");
      return { source: id, url: `https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${id}&count=6&maxlength=0&format=json` };
    }
    case "youtube": {
      const id = /(UC[\w-]{22})/.exec(v)?.[1];
      if (!id) throw new Error("Couldn't find the YouTube channel id — paste the channel link.");
      return { source: id, url: `https://www.youtube.com/feeds/videos.xml?channel_id=${id}` };
    }
    case "reddit": {
      const sub = /(?:reddit\.com)?\/?r\/([\w]{2,21})/i.exec(v)?.[1] ?? /^[\w]{2,21}$/.exec(v)?.[0];
      if (!sub) throw new Error("Use a subreddit name or link (e.g. r/gaming).");
      return { source: sub, url: `https://www.reddit.com/r/${sub}/new/.rss?limit=10` };
    }
    case "github": {
      const m = /(?:github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git|\/.*)?$/.exec(v.replace(/^https?:\/\//, ""));
      if (!m || m[1] === "github.com") throw new Error("Use owner/repo or a GitHub repo link.");
      return { source: `${m[1]}/${m[2]}`, url: `https://github.com/${m[1]}/${m[2]}/releases.atom` };
    }
    case "rss": {
      if (!/^https?:\/\/[^\s]+$/i.test(v)) throw new Error("Paste the full feed URL (https://…).");
      return { source: v, url: v };
    }
  }
}

/** Steam news JSON → items. Patch notes / updates only when asked. */
export function parseSteamNews(json: unknown, updatesOnly: boolean): FeedItem[] {
  const items = ((json as { appnews?: { newsitems?: { gid: string; title: string; url: string; contents: string; date: number; feedname?: string; feed_type?: number; tags?: string[]; author?: string }[] } }).appnews?.newsitems ?? []);
  return items
    .filter((n) => !updatesOnly || n.tags?.includes("patchnotes") || /\b(update|patch|hotfix|release notes|changelog|version)\b/i.test(n.title))
    .filter((n) => !updatesOnly || n.feed_type === 1 || n.feedname === "steam_community_announcements" || n.tags?.includes("patchnotes"))
    .map((n) => ({
      id: n.gid, title: n.title, url: n.url, summary: plainText(n.contents.replace(/\{STEAM_CLAN_IMAGE\}\/\S+/g, "")),
      image: /\{STEAM_CLAN_IMAGE\}\/(\S+?\.(?:png|jpe?g|gif|webp))/i.exec(n.contents)?.[1] ? `https://clan.akamai.steamstatic.com/images/${/\{STEAM_CLAN_IMAGE\}\/(\S+?\.(?:png|jpe?g|gif|webp))/i.exec(n.contents)![1]}` : firstImg(n.contents),
      date: new Date(n.date * 1000).toISOString(), author: n.author || n.feedname,
    }));
}

/** Keyword filter: empty list = everything. Matches title or summary, case-insensitive. */
export const matchesKeywords = (item: FeedItem, keywords: string[]) =>
  !keywords.length || keywords.some((k) => `${item.title} ${item.summary}`.toLowerCase().includes(k.toLowerCase()));
