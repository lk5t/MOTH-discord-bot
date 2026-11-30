import { EmbedBuilder, type Guild } from "discord.js";
import { and, asc, eq, isNull, lt, or } from "drizzle-orm";
import { feeds, getDb, getGuildConfig, hexToInt, matchesKeywords, normaliseFeedSource, parseFeed, parseSteamNews, renderTemplate, type FeedItem } from "@moth/core";
import { safeFetch } from "../lib/http.js";
import { log, runtime } from "../context.js";

/**
 * Game & content updates: Steam patch notes/news, YouTube uploads, Reddit,
 * GitHub releases and any RSS/Atom feed, posted to a channel. Checked every
 * ~10 minutes, a few feeds at a time, so it stays light on small servers.
 */

type Feed = typeof feeds.$inferSelect;
const KIND_LABEL: Record<Feed["kind"], string> = { steam: "Steam", youtube: "YouTube", reddit: "Reddit", github: "GitHub", rss: "Feed" };
const KIND_COLOR: Record<Feed["kind"], number> = { steam: 0x1b2838, youtube: 0xff0000, reddit: 0xff4500, github: 0x24292f, rss: 0xdc143c };

export async function fetchItems(f: Pick<Feed, "kind" | "source" | "updatesOnly">): Promise<{ title: string; items: FeedItem[] }> {
  const { url } = normaliseFeedSource(f.kind, f.source);
  const res = await safeFetch(url);
  if (res.status === 403 && f.kind === "reddit") throw new Error("Reddit blocked this server (they block many hosting providers). Try an RSS feed from another site.");
  if (res.status >= 400) throw new Error(`The source answered ${res.status}`);
  if (f.kind === "steam") return { title: "", items: parseSteamNews(JSON.parse(res.text), f.updatesOnly) };
  return parseFeed(res.text);
}

function embedFor(f: Feed, item: FeedItem, guildAccent: string): EmbedBuilder {
  const e = new EmbedBuilder().setColor(f.kind === "rss" ? hexToInt(guildAccent) ?? KIND_COLOR.rss : KIND_COLOR[f.kind])
    .setTitle(item.title.slice(0, 256)).setDescription(item.summary.slice(0, 1500) || null)
    .setAuthor({ name: `${f.name} · ${KIND_LABEL[f.kind]}`.slice(0, 256), iconURL: f.imageUrl && /^https:/.test(f.imageUrl) ? f.imageUrl : undefined })
    .setFooter({ text: f.kind === "steam" ? "Steam news" : item.author ?? KIND_LABEL[f.kind] });
  if (/^https?:\/\//.test(item.url)) e.setURL(item.url);
  const img = item.image ?? (f.kind === "steam" ? f.imageUrl : undefined);
  if (img && /^https:\/\//.test(img)) e.setImage(img);
  if (item.date && !Number.isNaN(Date.parse(item.date))) e.setTimestamp(new Date(item.date));
  return e;
}

/** Posts an item. Used by the poller and by "Send latest now". */
export async function postItem(guild: Guild, f: Feed, item: FeedItem) {
  const ch = guild.channels.cache.get(f.channelId);
  if (!ch?.isTextBased() || !("send" in ch)) throw new Error("The updates channel no longer exists");
  const cfg = await getGuildConfig(guild.id);
  const text = renderTemplate(f.message, { vars: { title: item.title, url: item.url, source: f.name, author: item.author ?? "" }, server: { id: guild.id, name: guild.name, memberCount: guild.memberCount } });
  const content = [f.roleId ? `<@&${f.roleId}>` : "", text.trim() === item.title ? "" : text].filter(Boolean).join(" ").slice(0, 2000);
  const msg = await ch.send({ content: content || undefined, embeds: [embedFor(f, item, cfg.general.accentColor)], allowedMentions: { roles: f.roleId ? [f.roleId] : [] } });
  if ("crosspostable" in msg && msg.crosspostable) await msg.crosspost().catch(() => undefined);
}

async function check(f: Feed) {
  const db = getDb();
  const guild = runtime.client?.guilds.cache.get(f.guildId);
  if (!guild) return;
  try {
    const { items } = await fetchItems(f);
    const seen = new Set(f.seen);
    // Oldest first, only new ones, max 3 per check so a busy feed can't flood the channel.
    const fresh = items.filter((i) => !seen.has(i.id)).reverse();
    const toPost = f.primed ? fresh.filter((i) => matchesKeywords(i, f.keywords)).slice(-3) : [];
    for (const item of toPost) await postItem(guild, f, item);
    const nextSeen = [...items.map((i) => i.id), ...f.seen].filter((v, i, a) => a.indexOf(v) === i).slice(0, 80);
    await db.update(feeds).set({ seen: nextSeen, primed: true, lastCheckedAt: new Date(), lastError: null, ...(toPost.length ? { lastPostAt: new Date() } : {}) }).where(eq(feeds.id, f.id));
  } catch (err) {
    await db.update(feeds).set({ lastCheckedAt: new Date(), lastError: (err as Error).message.slice(0, 300) }).where(eq(feeds.id, f.id));
    log.debug({ err, feed: f.id }, "feed check failed");
  }
}

/** Called every 2 minutes: checks up to 15 feeds that haven't been checked for 10 minutes. */
export async function pollFeeds() {
  const due = await getDb().select().from(feeds)
    .where(and(eq(feeds.enabled, true), or(isNull(feeds.lastCheckedAt), lt(feeds.lastCheckedAt, new Date(Date.now() - 10 * 60_000)))))
    .orderBy(asc(feeds.lastCheckedAt)).limit(15);
  for (const f of due) await check(f);
}

/** "Send latest now" from the dashboard: posts the newest matching item and primes the feed. */
export async function sendLatest(guild: Guild, feedId: string) {
  const [f] = await getDb().select().from(feeds).where(and(eq(feeds.id, feedId), eq(feeds.guildId, guild.id)));
  if (!f) throw new Error("Feed not found");
  const { items } = await fetchItems(f);
  const item = items.find((i) => matchesKeywords(i, f.keywords));
  if (!item) throw new Error(f.kind === "steam" && f.updatesOnly ? "No recent updates found for that game (try turning off 'updates only')." : "Nothing matched yet.");
  await postItem(guild, f, item);
  await getDb().update(feeds).set({ seen: [...new Set([...items.map((i) => i.id), ...f.seen])].slice(0, 80), primed: true, lastCheckedAt: new Date(), lastPostAt: new Date(), lastError: null }).where(eq(feeds.id, f.id));
  return { title: item.title };
}

/** Looks a source up when it's added: Steam name + header image, YouTube channel id from any channel link. */
export async function describeSource(kind: Feed["kind"], input: string): Promise<{ source: string; name: string; imageUrl: string | null; preview: FeedItem[] }> {
  let value = input.trim();
  if (kind === "youtube" && !/UC[\w-]{22}/.test(value)) {
    // @handle or /c/ links: read the channel id from the channel page.
    const page = await safeFetch(value.startsWith("http") ? value : `https://www.youtube.com/${value.startsWith("@") ? value : `@${value}`}`, { accept: "text/html" });
    // The page's own canonical link / externalId is the channel; plain "channelId" can be a recommended channel.
    const id = /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/.exec(page.text)?.[1]
      ?? /"externalId":"(UC[\w-]{22})"/.exec(page.text)?.[1] ?? /<meta itemprop="(?:identifier|channelId)" content="(UC[\w-]{22})"/.exec(page.text)?.[1];
    if (!id) throw new Error("Couldn't find that YouTube channel.");
    value = id;
  }
  if (kind === "steam" && !/^\d+$/.test(value) && !/store\.steampowered\.com\/app\/\d+/.test(value)) {
    const search = await safeFetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(value)}&cc=us&l=en`, { accept: "application/json" });
    const first = (JSON.parse(search.text) as { items?: { id: number }[] }).items?.[0];
    if (!first) throw new Error("No Steam game found with that name.");
    value = String(first.id);
  }
  const { source } = normaliseFeedSource(kind, value);
  const { title, items } = await fetchItems({ kind, source, updatesOnly: false });
  let name = title || source; let imageUrl: string | null = null;
  if (kind === "steam") {
    const d = await safeFetch(`https://store.steampowered.com/api/appdetails?appids=${source}&filters=basic`, { accept: "application/json" }).catch(() => null);
    const data = d ? (JSON.parse(d.text) as Record<string, { success: boolean; data?: { name: string; header_image: string } }>)[source] : undefined;
    if (data?.success && data.data) { name = data.data.name; imageUrl = data.data.header_image; }
  }
  if (kind === "youtube") name = title.replace(/^YouTube\s*/i, "") || name;
  if (kind === "reddit") name = `r/${source}`;
  if (kind === "github") name = source;
  return { source, name: name.slice(0, 100), imageUrl, preview: items.slice(0, 3) };
}
