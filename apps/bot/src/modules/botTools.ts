import type { Guild, Message } from "discord.js";
import { Cron } from "croner";
import { and, eq } from "drizzle-orm";
import { featureState, getDb, getGuildConfig, messageTemplateSchema, scheduledJobs, scheduledPosts } from "@moth/core";
import { messagePayload, templateContext } from "../lib/embeds.js";
import { log, runtime } from "../context.js";

// ───────── Scheduled posts ─────────
type Post = typeof scheduledPosts.$inferSelect;
const crons = new Map<string, Cron>();

export async function sendScheduledPost(guild: Guild, p: Post) {
  const ch = guild.channels.cache.get(p.channelId);
  if (!ch?.isTextBased() || !("send" in ch)) throw new Error("Channel not found");
  const tpl = messageTemplateSchema.parse(p.message);
  const payload = messagePayload(tpl, templateContext({ guild, channel: { id: ch.id, name: ch.name } }), true);
  if (p.pingRoleId) { payload.content = `<@&${p.pingRoleId}> ${payload.content === "​" ? "" : payload.content ?? ""}`.trim(); payload.allowedMentions = { roles: [p.pingRoleId] }; }
  const msg = await ch.send(payload);
  if ("crosspostable" in msg && msg.crosspostable) await msg.crosspost().catch(() => undefined);
  await getDb().update(scheduledPosts).set({ lastRunAt: new Date(), ...(p.cron ? {} : { enabled: false }) }).where(eq(scheduledPosts.id, p.id));
}

/** (Re)loads every guild's scheduled posts. Cheap: a cron timer per post. */
export async function loadScheduledPosts(guildId?: string) {
  for (const [k, c] of crons) if (!guildId || k.startsWith(`${guildId}:`)) { c.stop(); crons.delete(k); }
  const rows = await getDb().select().from(scheduledPosts).where(guildId ? and(eq(scheduledPosts.enabled, true), eq(scheduledPosts.guildId, guildId)) : eq(scheduledPosts.enabled, true));
  for (const p of rows) {
    const fire = () => {
      const guild = runtime.client?.guilds.cache.get(p.guildId);
      if (guild) void sendScheduledPost(guild, p).catch((err) => log.warn({ err, post: p.id }, "scheduled post failed"));
    };
    try {
      if (p.cron) crons.set(`${p.guildId}:${p.id}`, new Cron(p.cron, { timezone: p.timezone, protect: true }, fire));
      else if (p.runAt && p.runAt.getTime() > Date.now() - 60_000) crons.set(`${p.guildId}:${p.id}`, new Cron(new Date(Math.max(p.runAt.getTime(), Date.now() + 1000)), { timezone: p.timezone }, fire));
    } catch (err) { log.warn({ err, post: p.id }, "invalid schedule"); }
  }
}

// ───────── Bump reminder (Disboard) ─────────
const DISBOARD = "302050872383242240";

export async function handleBump(message: Message<true>) {
  if (message.author.id !== DISBOARD) return;
  const cfg = await getGuildConfig(message.guildId);
  if (!cfg.bump.enabled) return;
  const text = `${message.content} ${message.embeds.map((e) => `${e.title ?? ""} ${e.description ?? ""}`).join(" ")}`;
  if (!/bump done/i.test(text)) return;
  const bumper = message.interactionMetadata?.user ?? message.interaction?.user;
  if (cfg.bump.thank && bumper) await message.channel.send({ content: `💜 Thanks for bumping, <@${bumper.id}>! I'll remind everyone in 2 hours.`, allowedMentions: { users: [] } }).catch(() => undefined);
  await getDb().insert(scheduledJobs).values({ guildId: message.guildId, kind: "bump-reminder", runAt: new Date(Date.now() + 2 * 3_600_000), payload: { channelId: message.channelId } });
}

export async function sendBumpReminder(guild: Guild, channelId: string) {
  const cfg = await getGuildConfig(guild.id);
  if (!cfg.bump.enabled) return;
  const ch = guild.channels.cache.get(channelId);
  if (!ch?.isTextBased() || !("send" in ch)) return;
  await ch.send({ content: `${cfg.bump.roleId ? `<@&${cfg.bump.roleId}> ` : ""}${cfg.bump.message}`, allowedMentions: { roles: cfg.bump.roleId ? [cfg.bump.roleId] : [] } });
}

// ───────── Counting ─────────
type CountState = { count: number; lastUserId: string | null; best: number };
const counts = new Map<string, CountState>();

async function countState(guildId: string): Promise<CountState> {
  const hit = counts.get(guildId);
  if (hit) return hit;
  const [row] = await getDb().select().from(featureState).where(and(eq(featureState.guildId, guildId), eq(featureState.key, "counting")));
  const s = (row?.value as CountState) ?? { count: 0, lastUserId: null, best: 0 };
  counts.set(guildId, s);
  return s;
}
const saveCount = (guildId: string, s: CountState) =>
  getDb().insert(featureState).values({ guildId, key: "counting", value: s as never }).onConflictDoUpdate({ target: [featureState.guildId, featureState.key], set: { value: s as never, updatedAt: new Date() } });

/** Returns true when the message belonged to the counting channel. */
export async function handleCounting(message: Message<true>): Promise<boolean> {
  const cfg = await getGuildConfig(message.guildId);
  if (!cfg.counting.enabled || message.channelId !== cfg.counting.channelId) return false;
  const m = /^\s*(\d{1,9})\b/.exec(message.content);
  if (!m) { await message.delete().catch(() => undefined); return true; }
  const s = await countState(message.guildId);
  const n = Number(m[1]);
  const twice = cfg.counting.alternate && s.lastUserId === message.author.id;
  if (n === s.count + 1 && !twice) {
    s.count = n; s.lastUserId = message.author.id; s.best = Math.max(s.best, n);
    await message.react(n % 100 === 0 ? "💯" : "✅").catch(() => undefined);
  } else {
    await message.react("❌").catch(() => undefined);
    const why = twice ? "you can't count twice in a row" : `the next number was **${s.count + 1}**`;
    if (cfg.counting.resetOnMistake) {
      await message.channel.send({ content: `💥 <@${message.author.id}> ruined it at **${s.count}** — ${why}. Back to **1**! (Best: ${s.best})`, allowedMentions: { users: [] } }).catch(() => undefined);
      s.count = 0; s.lastUserId = null;
    } else await message.delete().catch(() => undefined);
  }
  await saveCount(message.guildId, s).catch(() => undefined);
  return true;
}

// ───────── Bot nickname ─────────
export async function applyNickname(guild: Guild) {
  const cfg = await getGuildConfig(guild.id);
  const me = guild.members.me;
  const want = cfg.bot.nickname.trim() || null;
  if (me && me.nickname !== want) await me.setNickname(want, "MOTH bot settings").catch(() => undefined);
}
