import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits,
  type GuildMember, type GuildTextBasedChannel, type Message, type PermissionResolvable,
} from "discord.js";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { analyticsHourly, describeCoAction, getDb, getGuildConfig, modCases, parseCoOwner, resolveAIClient, scheduledJobs, type CoAction } from "@moth/core";
import { cid, type ComponentHandler } from "../commands/types.js";
import { brandEmbed, fail, ok, BRAND } from "../lib/embeds.js";
import { hasAccess, hierarchyError } from "../lib/permissions.js";
import { executeModAction } from "./moderation.js";
import { startGiveaway } from "./giveaways.js";
import { createPoll } from "./polls.js";
import { log } from "../context.js";

/**
 * Staff talk to MOTH like a co-owner: "@MOTH timeout @x for 10m for spam",
 * "@MOTH lock #general for 5 minutes", "@MOTH who's been causing trouble?".
 * Anything that changes the server is shown first and needs a Confirm press
 * from the same person.
 */

const pending = new Map<string, { action: CoAction; userId: string; channelId: string; expires: number }>();
setInterval(() => { for (const [k, v] of pending) if (v.expires < Date.now()) pending.delete(k); }, 60_000).unref();

const NEEDS: Record<CoAction["kind"], PermissionResolvable | "admin" | null> = {
  lock: PermissionFlagsBits.ManageChannels, unlock: PermissionFlagsBits.ManageChannels, slowmode: PermissionFlagsBits.ManageChannels,
  purge: PermissionFlagsBits.ManageMessages, timeout: PermissionFlagsBits.ModerateMembers, untimeout: PermissionFlagsBits.ModerateMembers,
  warn: PermissionFlagsBits.ModerateMembers, kick: PermissionFlagsBits.KickMembers, ban: PermissionFlagsBits.BanMembers, unban: PermissionFlagsBits.BanMembers,
  addrole: PermissionFlagsBits.ManageRoles, removerole: PermissionFlagsBits.ManageRoles, giveaway: PermissionFlagsBits.ManageGuild, poll: PermissionFlagsBits.ManageMessages,
  say: PermissionFlagsBits.ManageMessages, nick: PermissionFlagsBits.ManageNicknames, layout: "admin", report: null, stats: null, help: null,
};

const HELP = [
  "🔒 `lock #channel for 10m` · `unlock` · `slowmode 30s` / `slowmode off`",
  "🧹 `purge 50` · `purge 20 from @user`",
  "⏱️ `timeout @user for 1h for spamming` · `untimeout @user` · `warn @user reason`",
  "👢 `kick @user reason` · 🔨 `ban @user for 7d reason` · `unban <id>`",
  "🎭 `give @user @Role` · `remove @Role from @user` · `rename @user to Name`",
  "🎉 `giveaway Discord Nitro ending in 3 days 2 winners` · 📊 `poll: pizza or pasta? pizza, pasta`",
  "📣 `announce in #news: Game night at 8!`",
  "🏗️ `create a music section with a karaoke voice room` (drafted in the Architect)",
  "📋 `who's been causing trouble this week?` · 📈 `how's the server doing?`",
];

function mentionsOf(content: string, botId: string) {
  return {
    users: [...content.matchAll(/<@!?(\d{15,22})>/g)].map((m) => m[1]).filter((id) => id !== botId),
    channels: [...content.matchAll(/<#(\d{15,22})>/g)].map((m) => m[1]),
    roles: [...content.matchAll(/<@&(\d{15,22})>/g)].map((m) => m[1]),
  };
}

const aiAction = z.object({
  action: z.enum(["lock", "unlock", "slowmode", "purge", "timeout", "untimeout", "kick", "ban", "warn", "giveaway", "poll", "say", "none"]),
  user: z.string().optional(), channel: z.string().optional(), minutes: z.number().optional(), seconds: z.number().optional(), count: z.number().optional(),
  reason: z.string().optional(), prize: z.string().optional(), winners: z.number().optional(), question: z.string().optional(), options: z.array(z.string()).optional(), text: z.string().optional(),
});

/** Unusual phrasing: ask the AI (if one is set up) to map it onto the same small action set. */
async function aiParse(message: Message<true>, text: string, m: ReturnType<typeof mentionsOf>): Promise<CoAction | null> {
  const cfg = await getGuildConfig(message.guildId);
  const ai = await resolveAIClient(message.guildId, cfg.ai.providerId).catch(() => null);
  if (!ai) return null;
  try {
    const { data } = await ai.completeJson([
      { role: "system", content: `You turn a Discord moderator's request into ONE action as JSON: {"action": one of lock|unlock|slowmode|purge|timeout|untimeout|kick|ban|warn|giveaway|poll|say|none, "user": user id, "channel": channel id, "minutes", "seconds", "count", "reason", "prize", "winners", "question", "options": [..], "text"}. Use only ids from the lists. If it isn't a moderation/server action, use "none".` },
      { role: "user", content: `Request: ${text}\nMentioned users: ${m.users.join(", ") || "none"}\nMentioned channels: ${m.channels.join(", ") || "none"}` },
    ], aiAction, { maxTokens: 200, attempts: 1, signal: AbortSignal.timeout(30_000) });
    const user = data.user && m.users.includes(data.user) ? data.user : m.users[0];
    const channel = data.channel && m.channels.includes(data.channel) ? data.channel : m.channels[0] ?? null;
    switch (data.action) {
      case "lock": case "unlock": return { kind: data.action, channelId: channel, minutes: data.minutes };
      case "slowmode": return { kind: "slowmode", channelId: channel, seconds: Math.max(0, Math.min(21600, data.seconds ?? 10)) };
      case "purge": return data.count ? { kind: "purge", channelId: channel, count: Math.min(100, data.count), userId: data.user ? user : undefined } : null;
      case "timeout": return user ? { kind: "timeout", userId: user, minutes: data.minutes ?? 10, reason: data.reason } : null;
      case "untimeout": return user ? { kind: "untimeout", userId: user } : null;
      case "kick": return user ? { kind: "kick", userId: user, reason: data.reason } : null;
      case "ban": return user ? { kind: "ban", userId: user, minutes: data.minutes, reason: data.reason } : null;
      case "warn": return user ? { kind: "warn", userId: user, reason: data.reason ?? "Warned by staff" } : null;
      case "giveaway": return data.prize ? { kind: "giveaway", prize: data.prize, minutes: data.minutes ?? 1440, winners: data.winners ?? 1, channelId: channel } : null;
      case "poll": return data.question ? { kind: "poll", question: data.question, options: data.options?.length ? data.options.slice(0, 10) : ["Yes", "No"], channelId: channel } : null;
      case "say": return channel && data.text ? { kind: "say", channelId: channel, text: data.text } : null;
      default: return null;
    }
  } catch { return null; }
}

/** Returns true when the message was a co-owner request (handled here). */
export async function handleCoOwner(message: Message<true>): Promise<boolean> {
  const me = message.client.user.id;
  if (!new RegExp(`^<@!?${me}>`).test(message.content.trim()) || !message.member) return false;
  if (!(await hasAccess(message.member, "moderator"))) return false;
  const text = message.content.trim().replace(new RegExp(`^<@!?${me}>[,:]?\\s*`), "");
  if (!text) { await message.reply({ embeds: [brandEmbed("🦋 What can I do?", HELP.join("\n"))], allowedMentions: { repliedUser: false } }); return true; }
  const m = mentionsOf(text, me);
  let action = parseCoOwner(text, m);
  if (!action && /\b(lock|unlock|slow|purge|clear|timeout|mute|kick|ban|warn|giveaway|poll|announce|say)\b/i.test(text)) action = await aiParse(message, text, m);
  if (!action) return false; // ordinary chat → AI assistant (if enabled)

  if (action.kind === "help") { await message.reply({ embeds: [brandEmbed("🦋 Just ask me", `Mention me and say what you want:\n\n${HELP.join("\n")}\n\nAnything that changes the server asks you to confirm first.`)], allowedMentions: { repliedUser: false } }); return true; }
  if (action.kind === "report") { await message.reply({ embeds: [await report(message.guild.id, action.days)], allowedMentions: { parse: [] } }); return true; }
  if (action.kind === "stats") { await message.reply({ embeds: [await stats(message)], allowedMentions: { parse: [] } }); return true; }

  const need = NEEDS[action.kind];
  const allowed = need === "admin" ? await hasAccess(message.member, "admin") : !need || message.member.permissions.has(need);
  if (!allowed) { await message.reply({ embeds: [fail("You don't have the Discord permission for that.")], allowedMentions: { repliedUser: false } }); return true; }

  if (action.kind === "layout") {
    const { createSession } = await import("../architect/session.js");
    const { previewEmbeds, architectControls } = await import("../commands/architect.js");
    const waiting = await message.reply({ embeds: [brandEmbed("🏗️ Drafting that…", "Give me a moment.", BRAND.info)], allowedMentions: { repliedUser: false } });
    try {
      const s = await createSession(message.guild, message.author.id, "quick", action.request);
      await waiting.edit({ embeds: previewEmbeds(s), components: architectControls(s) });
    } catch (err) { await waiting.edit({ embeds: [fail((err as Error).message)] }); }
    return true;
  }

  const token = Math.random().toString(36).slice(2, 10);
  pending.set(token, { action, userId: message.author.id, channelId: message.channelId, expires: Date.now() + 120_000 });
  await message.reply({
    embeds: [brandEmbed("Confirm?", `${describeCoAction(action)}\n\n*Only you can confirm. Expires in 2 minutes.*`, BRAND.info)],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(cid("co", "yes", token)).setLabel("Confirm").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(cid("co", "no", token)).setLabel("Cancel").setStyle(ButtonStyle.Secondary),
    )],
    allowedMentions: { repliedUser: false, parse: [] },
  });
  return true;
}

async function execute(a: CoAction, actor: GuildMember, here: GuildTextBasedChannel): Promise<string> {
  const guild = actor.guild;
  const chan = (id: string | null) => (id ? guild.channels.cache.get(id) : here);
  const member = async (id: string) => {
    const t = await guild.members.fetch(id).catch(() => null);
    if (!t) throw new Error("That member isn't in the server.");
    const h = hierarchyError(actor, t); if (h) throw new Error(h);
    return t;
  };
  const reason = (r?: string) => `${r ?? "No reason given"} — via @MOTH by ${actor.user.username}`;
  switch (a.kind) {
    case "lock": case "unlock": {
      const ch = chan(a.channelId);
      if (!ch || ch.isThread() || !("permissionOverwrites" in ch)) throw new Error("I can't lock that channel.");
      const lock = a.kind === "lock";
      await ch.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: lock ? false : null, AddReactions: lock ? false : null, CreatePublicThreads: lock ? false : null, SendMessagesInThreads: lock ? false : null }, { reason: reason() });
      if (lock && a.kind === "lock" && a.minutes) await getDb().insert(scheduledJobs).values({ guildId: guild.id, kind: "unlock-channel", runAt: new Date(Date.now() + a.minutes * 60_000), payload: { channelId: ch.id } });
      return lock ? `🔒 Locked <#${ch.id}>${a.kind === "lock" && a.minutes ? ` — unlocks automatically in ${a.minutes} min` : ""}.` : `🔓 Unlocked <#${ch.id}>.`;
    }
    case "slowmode": {
      const ch = chan(a.channelId);
      if (!ch || !("setRateLimitPerUser" in ch)) throw new Error("That channel doesn't support slowmode.");
      await ch.setRateLimitPerUser(a.seconds, reason());
      return a.seconds ? `🐢 Slowmode set to ${a.seconds}s in <#${ch.id}>.` : `🐢 Slowmode off in <#${ch.id}>.`;
    }
    case "purge": {
      const ch = chan(a.channelId);
      if (!ch?.isTextBased() || !("bulkDelete" in ch)) throw new Error("I can't purge that channel.");
      const fetched = await ch.messages.fetch({ limit: 100 });
      const pick = [...fetched.values()].filter((x) => !a.userId || x.author.id === a.userId).slice(0, a.count + (a.userId ? 0 : 1));
      const deleted = await ch.bulkDelete(pick, true);
      return `🧹 Deleted ${Math.max(0, deleted.size - (a.userId ? 0 : 1))} message(s).`;
    }
    case "timeout": await executeModAction({ guild, target: await member(a.userId), moderator: actor.user, type: "timeout", durationMs: a.minutes * 60_000, reason: reason(a.reason) }); return `⏱️ <@${a.userId}> timed out for ${a.minutes} min.`;
    case "untimeout": await executeModAction({ guild, target: await member(a.userId), moderator: actor.user, type: "untimeout", reason: reason() }); return `⏱️ <@${a.userId}>'s timeout removed.`;
    case "warn": await executeModAction({ guild, target: await member(a.userId), moderator: actor.user, type: "warn", reason: reason(a.reason) }); return `⚠️ <@${a.userId}> warned.`;
    case "kick": await executeModAction({ guild, target: await member(a.userId), moderator: actor.user, type: "kick", reason: reason(a.reason) }); return `👢 <@${a.userId}> kicked.`;
    case "ban": {
      const t = await guild.members.fetch(a.userId).catch(() => null);
      if (t) { const h = hierarchyError(actor, t); if (h) throw new Error(h); }
      await executeModAction({ guild, target: t ?? await guild.client.users.fetch(a.userId), moderator: actor.user, type: "ban", durationMs: a.minutes ? a.minutes * 60_000 : null, reason: reason(a.reason) });
      return `🔨 <@${a.userId}> banned${a.minutes ? ` for ${Math.round(a.minutes / 1440) || 1} day(s)` : ""}.`;
    }
    case "unban": await executeModAction({ guild, target: await guild.client.users.fetch(a.userId), moderator: actor.user, type: "unban", reason: reason() }); return `♻️ \`${a.userId}\` unbanned.`;
    case "addrole": case "removerole": {
      const t = await guild.members.fetch(a.userId).catch(() => null);
      const role = guild.roles.cache.get(a.roleId);
      if (!t || !role) throw new Error("Member or role not found.");
      if (!role.editable) throw new Error("That role is above MOTH's role.");
      if (actor.id !== guild.ownerId && role.position >= actor.roles.highest.position) throw new Error("That role is above or equal to your highest role.");
      if (a.kind === "addrole") await t.roles.add(role, reason()); else await t.roles.remove(role, reason());
      return a.kind === "addrole" ? `➕ Gave <@&${role.id}> to <@${t.id}>.` : `➖ Removed <@&${role.id}> from <@${t.id}>.`;
    }
    case "nick": { const t = await member(a.userId); await t.setNickname(a.nickname, reason()); return a.nickname ? `🏷️ Renamed <@${t.id}>.` : `🏷️ Reset <@${t.id}>'s nickname.`; }
    case "giveaway": {
      const ch = chan(a.channelId);
      if (!ch?.isTextBased() || !("send" in ch)) throw new Error("Pick a text channel for the giveaway.");
      await startGiveaway(ch as never, { guildId: guild.id, prize: a.prize, winners: a.winners, durationMs: a.minutes * 60_000, hostId: actor.id });
      return `🎉 Giveaway for **${a.prize}** started in <#${ch.id}>.`;
    }
    case "poll": {
      const ch = chan(a.channelId);
      if (!ch?.isTextBased() || !("send" in ch)) throw new Error("Pick a text channel for the poll.");
      await createPoll(ch as never, { guildId: guild.id, question: a.question, options: a.options, multiple: false, creatorId: actor.id });
      return `📊 Poll posted in <#${ch.id}>.`;
    }
    case "say": {
      const ch = guild.channels.cache.get(a.channelId);
      if (!ch?.isTextBased() || !("send" in ch)) throw new Error("Channel not found.");
      await ch.send({ content: a.text, allowedMentions: { parse: [] } });
      return `📣 Posted in <#${ch.id}>.`;
    }
    default: return "Done.";
  }
}

async function report(guildId: string, days: number) {
  const since = new Date(Date.now() - days * 86_400_000);
  const db = getDb();
  const rows = await db.select({ targetId: modCases.targetId, tag: sql<string>`max(${modCases.targetTag})`, n: sql<number>`count(*)::int`, types: sql<string>`string_agg(distinct ${modCases.type}, ', ')` })
    .from(modCases).where(and(eq(modCases.guildId, guildId), gte(modCases.createdAt, since))).groupBy(modCases.targetId).orderBy(desc(sql`3`)).limit(8);
  const [tot] = await db.select({ n: sql<number>`count(*)::int`, auto: sql<number>`count(*) filter (where ${modCases.automated})::int` }).from(modCases).where(and(eq(modCases.guildId, guildId), gte(modCases.createdAt, since)));
  return brandEmbed(`📋 Moderation · last ${days === 1 ? "24 hours" : "7 days"}`, rows.length
    ? `**${tot.n}** actions (${tot.auto} automatic).\n\n**Most actioned:**\n${rows.map((r, i) => `${i + 1}. <@${r.targetId}> — ${r.n}× (${r.types})`).join("\n")}`
    : "Nothing to report — it's been quiet. ✨");
}

async function stats(message: Message<true>) {
  const g = message.guild;
  const [w] = await getDb().select({ messages: sql<number>`coalesce(sum(messages),0)::int`, joins: sql<number>`coalesce(sum(joins),0)::int`, leaves: sql<number>`coalesce(sum(leaves),0)::int` })
    .from(analyticsHourly).where(and(eq(analyticsHourly.guildId, g.id), gte(analyticsHourly.hour, new Date(Date.now() - 7 * 86_400_000))));
  return brandEmbed(`📈 ${g.name} this week`, `👥 **${g.memberCount.toLocaleString()}** members (+${w.joins} / −${w.leaves})\n💬 **${w.messages.toLocaleString()}** messages (${Math.round(w.messages / 7).toLocaleString()}/day)\n💎 ${g.premiumSubscriptionCount ?? 0} boosts`);
}

export const coOwnerComponents: ComponentHandler = {
  prefix: "co",
  async handle(i, [action, token]) {
    const p = pending.get(token);
    if (!p || p.expires < Date.now()) return i.isButton() ? i.update({ embeds: [fail("That request expired — ask me again.")], components: [] }) : undefined;
    if (p.userId !== i.user.id) return i.reply({ embeds: [fail("Only the person who asked can confirm this.")], ephemeral: true });
    pending.delete(token);
    if (action === "no") return i.isButton() ? i.update({ embeds: [brandEmbed(undefined, "Cancelled.", BRAND.info)], components: [] }) : undefined;
    if (!i.isButton()) return;
    await i.deferUpdate();
    try {
      const here = (i.guild.channels.cache.get(p.channelId) ?? i.channel) as GuildTextBasedChannel;
      const result = await execute(p.action, i.member, here);
      await i.editReply({ embeds: [ok(result)], components: [] });
    } catch (err) {
      log.debug({ err }, "co-owner action failed");
      await i.editReply({ embeds: [fail((err as Error).message)], components: [] });
    }
  },
};
