import {
  ActionRowBuilder, AuditLogEvent, ButtonBuilder, ButtonStyle, ChannelType, GuildScheduledEventStatus, PermissionFlagsBits,
  type ForumChannel, type Guild, type GuildMember, type GuildScheduledEvent, type Interaction, type Message, type PartialGuildMember,
  type PartialGuildScheduledEvent, type Role, type TextChannel, type ThreadChannel, type NonThreadGuildBasedChannel,
} from "discord.js";
import { and, desc, eq, gte, isNotNull, isNull, lt, sql } from "drizzle-orm";
import {
  analyticsHourly, badName, channelActivity, detectScam, detectSecrets, fingerprint, fixSocialLinks, foldName, getDb, getGuildConfig,
  ipLoggerIn, memberBackups, messageLinksIn, modCases, priorityFor, shortLinksIn, similarity, soundsSolved, ticketPanels, tickets, type GuildConfig,
} from "@moth/core";
import { brandEmbed, BRAND } from "../lib/embeds.js";
import { sendLog } from "../lib/logs.js";
import { finalDestination } from "../lib/http.js";
import { cid, type ComponentHandler } from "../commands/types.js";
import { respond } from "../lib/util.js";
import { phishingSet } from "./trust.js";
import { log } from "../context.js";

/**
 * MOTH's hands-off automations. Each is one switch in `cfg.auto`, with safe
 * defaults, and none needs setting up beyond that.
 */

const DANGEROUS = PermissionFlagsBits.Administrator | PermissionFlagsBits.ManageGuild | PermissionFlagsBits.ManageRoles | PermissionFlagsBits.ManageChannels
  | PermissionFlagsBits.BanMembers | PermissionFlagsBits.KickMembers | PermissionFlagsBits.ManageWebhooks | PermissionFlagsBits.MentionEveryone | PermissionFlagsBits.ModerateMembers | PermissionFlagsBits.ManageMessages;
const permNames = (bits: bigint) => Object.entries(PermissionFlagsBits).filter(([, v]) => (bits & v) === v && (DANGEROUS & v) === v).map(([k]) => k.replace(/([a-z])([A-Z])/g, "$1 $2"));
const isStaff = (m: GuildMember, cfg: GuildConfig) => m.permissions.has(PermissionFlagsBits.ManageMessages) || m.permissions.has(PermissionFlagsBits.Administrator) || cfg.moderation.moderatorRoleIds.some((r) => m.roles.cache.has(r));
const temp = async (m: Message, text: string, ms = 10_000) => { const r = !("send" in m.channel) ? null : await m.channel.send({ content: text, allowedMentions: { users: [m.author.id] } }).catch(() => null); if (r) setTimeout(() => void r.delete().catch(() => undefined), ms).unref(); };
const once = new Map<string, number>();
/** True the first time `key` is seen within `ms`. */
const firstIn = (key: string, ms: number) => { const t = once.get(key); if (t && Date.now() - t < ms) return false; once.set(key, Date.now()); if (once.size > 20_000) once.clear(); return true; };

// ═════════ Messages ═════════

/** Runs the message automations. Returns true if the message was removed. */
export async function autoMessage(message: Message<true>): Promise<boolean> {
  if (message.author.bot || !message.member) return false;
  const cfg = await getGuildConfig(message.guildId);
  const a = cfg.auto;
  const staff = isStaff(message.member, cfg);
  const text = message.content;

  if (a.secretScanner && text.length > 20) {
    const found = detectSecrets(text);
    if (found.length && await message.delete().then(() => true).catch(() => false)) {
      await message.author.send({ embeds: [brandEmbed("🔐 I deleted your message to protect you", `It looked like it contained a **${found.join(", ")}** in **${message.guild.name}**. Anyone could have copied it.\n\n**Reset/regenerate it now** — it may already have been seen.`, BRAND.warning)] }).catch(() => undefined);
      await sendLog(message.guild, "security", brandEmbed("🔐 Secret removed", `<@${message.author.id}> posted a ${found.join(", ")} in <#${message.channelId}>. Deleted and the member was told to reset it.`, BRAND.warning));
      return true;
    }
  }
  if (a.ipLoggers && !staff) {
    const ip = ipLoggerIn(text);
    if (ip && await message.delete().then(() => true).catch(() => false)) {
      await temp(message, `🕵️ <@${message.author.id}>, links to IP-grabbing sites (${ip}) aren't allowed.`);
      await sendLog(message.guild, "security", brandEmbed("🕵️ IP logger link removed", `<@${message.author.id}> posted ${ip} in <#${message.channelId}>.`, BRAND.warning));
      return true;
    }
  }
  if (a.copyPasteRaid && !staff && await copyPaste(message)) return true;
  if (a.crossPostCleaner && !staff && await crossPost(message)) return true;
  if (a.autoSlowmode) slowmodeTrack(message);
  if (a.shortLinks) void revealShortLinks(message, staff).catch(() => undefined);
  if (a.staffPingGuard && !staff) void staffPing(message, cfg).catch(() => undefined);
  if (a.messagePreviews) void previews(message, cfg).catch(() => undefined);
  if (a.linkFixer) void fixLinks(message).catch(() => undefined);
  if (a.autoPublish && message.channel.type === ChannelType.GuildAnnouncement && message.crosspostable) void message.crosspost().catch(() => undefined);
  if (a.forumSolved) void forumSolved(message).catch(() => undefined);
  if (a.afk) void afkMessage(message).catch(() => undefined);
  return false;
}

// Copy-paste raid: the same text from several brand-new members within a minute.
const pastes = new Map<string, { at: number; users: Map<string, Message<true>[]> }>();
async function copyPaste(message: Message<true>): Promise<boolean> {
  if (message.content.length < 12 || !message.member?.joinedTimestamp || Date.now() - message.member.joinedTimestamp > 86_400_000) return false;
  const key = `${message.guildId}:${fingerprint(message.content)}`;
  let e = pastes.get(key);
  if (!e || Date.now() - e.at > 60_000) { e = { at: Date.now(), users: new Map() }; pastes.set(key, e); }
  if (pastes.size > 5000) for (const [k, v] of pastes) if (Date.now() - v.at > 60_000) pastes.delete(k);
  e.users.set(message.author.id, [...(e.users.get(message.author.id) ?? []), message]);
  if (e.users.size < 4) return false;
  const all = [...e.users.values()].flat();
  e.users.clear();
  for (const m of all) { await m.delete().catch(() => undefined); await m.member?.timeout(3_600_000, "Copy-paste raid").catch(() => undefined); }
  await sendLog(message.guild, "security", brandEmbed("🧨 Copy-paste raid stopped", `${new Set(all.map((m) => m.author.id)).size} new members posted the same message within a minute. Messages deleted and the accounts timed out for 1 hour:\n${[...new Set(all.map((m) => `<@${m.author.id}>`))].join(" ")}\n> ${message.content.slice(0, 200)}`, BRAND.danger));
  return true;
}

// Cross-posting: the same message in 3+ channels within a minute.
const recent = new Map<string, { fp: string; channelId: string; msg: Message<true>; at: number }[]>();
async function crossPost(message: Message<true>): Promise<boolean> {
  if (message.content.length < 20) return false;
  const key = `${message.guildId}:${message.author.id}`;
  const fp = fingerprint(message.content);
  const list = (recent.get(key) ?? []).filter((x) => Date.now() - x.at < 60_000);
  list.push({ fp, channelId: message.channelId, msg: message, at: Date.now() });
  recent.set(key, list.slice(-10));
  if (recent.size > 10_000) recent.clear();
  const same = list.filter((x) => x.fp === fp);
  if (new Set(same.map((x) => x.channelId)).size < 3) return false;
  for (const x of same.slice(1)) await x.msg.delete().catch(() => undefined);
  recent.set(key, list.filter((x) => x.fp !== fp).concat(same[0]));
  await temp(message, `📋 <@${message.author.id}>, please post that in one channel only — I removed the copies.`);
  return true;
}

// Auto-slowmode: turns on when a channel floods, off again once it calms down.
const traffic = new Map<string, { at: number; author: string }[]>();
const slowed = new Map<string, number>(); // channelId → when we set it
function slowmodeTrack(message: Message<true>) {
  const ch = message.channel;
  if (ch.type !== ChannelType.GuildText) return;
  const list = (traffic.get(ch.id) ?? []).filter((x) => Date.now() - x.at < 10_000);
  list.push({ at: Date.now(), author: message.author.id });
  traffic.set(ch.id, list);
  if (list.length >= 15 && new Set(list.map((x) => x.author)).size >= 4 && ch.rateLimitPerUser === 0 && !slowed.has(ch.id)) {
    slowed.set(ch.id, Date.now());
    void ch.setRateLimitPerUser(5, "MOTH auto-slowmode: channel is flooding").then(() => ch.send({ content: "🐢 Busy in here! Slowmode is on for a few minutes." })).catch(() => slowed.delete(ch.id));
  }
}
export async function slowmodeSweep(guilds: Iterable<Guild>) {
  for (const g of guilds) for (const [id, at] of slowed) {
    const ch = g.channels.cache.get(id) as TextChannel | undefined;
    if (!ch) continue;
    const busy = (traffic.get(id) ?? []).filter((x) => Date.now() - x.at < 60_000).length;
    if (Date.now() - at > 3 * 60_000 && busy < 8) { slowed.delete(id); if (ch.rateLimitPerUser === 5) await ch.setRateLimitPerUser(0, "MOTH auto-slowmode: calm again").catch(() => undefined); }
  }
}

async function revealShortLinks(message: Message<true>, staff: boolean) {
  const links = shortLinksIn(message.content);
  if (!links.length) return;
  const out: string[] = [];
  for (const u of links) {
    const dest = await finalDestination(u.href).catch(() => null);
    if (!dest) continue;
    const verdict = detectScam(dest, phishingSet());
    if (verdict?.level === "scam" && !staff) {
      await message.delete().catch(() => undefined);
      await temp(message, `🎣 <@${message.author.id}>, that short link led to a known scam site, so I removed it.`);
      await sendLog(message.guild, "security", brandEmbed("🎣 Disguised scam link removed", `<@${message.author.id}> posted ${u.hostname}${u.pathname} → **${new URL(dest).hostname}** in <#${message.channelId}>.`, BRAND.danger));
      return;
    }
    const h = new URL(dest).hostname.replace(/^www\./, "");
    if (h !== u.hostname.replace(/^www\./, "")) out.push(`${u.hostname}${u.pathname} → **${h}**`);
  }
  if (out.length) await message.reply({ content: `-# 🔗 ${out.join(" · ")}`, allowedMentions: { parse: [], repliedUser: false } }).catch(() => undefined);
}

async function staffPing(message: Message<true>, cfg: GuildConfig) {
  const roles = [...message.mentions.roles.values()].filter((r) => cfg.moderation.moderatorRoleIds.includes(r.id) || r.permissions.has(PermissionFlagsBits.ManageMessages) || /\b(staff|mod|moderator|admin|support|helper)s?\b/i.test(r.name));
  if (!roles.length || !firstIn(`ping:${message.guildId}:${message.author.id}`, 10 * 60_000)) return;
  if (/ticket/i.test("name" in message.channel ? message.channel.name : "")) return;
  const [panel] = await getDb().select().from(ticketPanels).where(and(eq(ticketPanels.guildId, message.guildId), eq(ticketPanels.enabled, true))).limit(1);
  await message.reply({
    embeds: [brandEmbed(undefined, `👋 Staff have been notified. For anything private or that needs follow-up, a ticket is the fastest way to get help${panel?.channelId ? ` → <#${panel.channelId}>` : ""}.`, BRAND.info)],
    allowedMentions: { parse: [], repliedUser: false },
  }).catch(() => undefined);
}

async function previews(message: Message<true>, cfg: GuildConfig) {
  const links = messageLinksIn(message.content).filter((l) => l.guildId === message.guildId);
  if (!links.length) return;
  const vr = cfg.verification.verifiedRoleId ? message.guild.roles.cache.get(cfg.verification.verifiedRoleId) : undefined;
  const embeds = [];
  for (const l of links) {
    const ch = message.guild.channels.cache.get(l.channelId) ?? (await message.guild.channels.fetch(l.channelId).catch(() => null));
    if (!ch || !ch.isTextBased()) continue;
    // Only quote channels members can see anyway — never leak staff channels.
    const pub = ch.permissionsFor(message.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel) || (vr && ch.permissionsFor(vr)?.has(PermissionFlagsBits.ViewChannel));
    if (!pub || !ch.permissionsFor(message.member!)?.has(PermissionFlagsBits.ViewChannel)) continue;
    const m = await ch.messages.fetch(l.messageId).catch(() => null);
    if (!m || (!m.content && !m.attachments.size && !m.embeds.length)) continue;
    const e = brandEmbed(undefined, (m.content || m.embeds[0]?.description || "*attachment*").slice(0, 1500))
      .setAuthor({ name: m.member?.displayName ?? m.author.username, iconURL: m.author.displayAvatarURL({ size: 64 }) })
      .addFields({ name: "​", value: `[Jump to message](${m.url}) · <#${ch.id}>` }).setTimestamp(m.createdAt);
    const img = m.attachments.find((x) => x.contentType?.startsWith("image/"));
    if (img) e.setImage(img.url);
    embeds.push(e);
  }
  if (embeds.length) await message.reply({ embeds, allowedMentions: { parse: [], repliedUser: false } }).catch(() => undefined);
}

async function fixLinks(message: Message<true>) {
  const fixed = fixSocialLinks(message.content);
  if (!fixed.length) return;
  await message.reply({ content: fixed.join("\n"), allowedMentions: { parse: [], repliedUser: false } }).catch(() => undefined);
  await message.suppressEmbeds(true).catch(() => undefined);
}

async function forumSolved(message: Message<true>) {
  const th = message.channel;
  if (!th.isThread() || th.parent?.type !== ChannelType.GuildForum || message.author.id !== th.ownerId || th.locked) return;
  if (!soundsSolved(message.content) || !firstIn(`solved:${th.id}`, 24 * 3_600_000)) return;
  await message.reply({ content: "🎉 Glad it's sorted! Mark this post as solved?", components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(cid("auto", "solved", th.id)).setLabel("Mark solved").setEmoji("✅").setStyle(ButtonStyle.Success))], allowedMentions: { parse: [], repliedUser: false } });
}

// ───────── AFK ─────────

const afk = new Map<string, { reason: string; since: number }>(); // guild:user
export function setAfk(guildId: string, userId: string, reason: string) { afk.set(`${guildId}:${userId}`, { reason: reason.slice(0, 200), since: Date.now() }); }
async function afkMessage(message: Message<true>) {
  const mine = afk.get(`${message.guildId}:${message.author.id}`);
  if (mine && Date.now() - mine.since > 15_000) { afk.delete(`${message.guildId}:${message.author.id}`); await temp(message, `👋 Welcome back <@${message.author.id}> — I've removed your AFK.`, 8000); }
  for (const u of message.mentions.users.values()) {
    const a = afk.get(`${message.guildId}:${u.id}`);
    if (a && firstIn(`afkr:${message.channelId}:${u.id}`, 120_000)) await message.reply({ content: `💤 **${message.guild.members.cache.get(u.id)?.displayName ?? u.username}** is AFK${a.reason ? `: ${a.reason}` : ""} — <t:${Math.floor(a.since / 1000)}:R>`, allowedMentions: { parse: [], repliedUser: false } }).catch(() => undefined);
  }
}

// ═════════ Members ═════════

const banCache = new Map<string, { at: number; list: { id: string; name: string; avatar: string | null }[] }>();
export async function autoJoin(member: GuildMember) {
  const cfg = await getGuildConfig(member.guild.id);
  const a = cfg.auto;
  if (member.user.bot) { if (a.botAddAlert) await botAdded(member); return; }
  if (a.nameCleaner) await cleanName(member, cfg);
  if (a.altDetector) await altCheck(member).catch(() => undefined);
  const v = cfg.verification;
  if (a.verifyReminder && v.enabled && v.verifiedRoleId && v.channelId) {
    setTimeout(() => void (async () => {
      const m = await member.guild.members.fetch(member.id).catch(() => null);
      if (!m || m.roles.cache.has(v.verifiedRoleId!)) return;
      await m.send({ embeds: [brandEmbed(`One step left to join ${member.guild.name}`, `You can't see any channels yet — press **Verify** in <#${v.channelId}> to get in. It takes a few seconds.`, BRAND.info)], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`https://discord.com/channels/${member.guild.id}/${v.channelId}`).setLabel("Go to #verify"))] }).catch(() => undefined);
    })(), 15 * 60_000).unref();
  }
}

async function botAdded(member: GuildMember) {
  const logs = member.guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog) ? await member.guild.fetchAuditLogs({ type: AuditLogEvent.BotAdd, limit: 3 }).catch(() => null) : null;
  const by = logs?.entries.find((e) => e.targetId === member.id)?.executorId;
  const perms = permNames(member.permissions.bitfield);
  const e = brandEmbed("🤖 A bot was added", `**${member.user.username}** was added${by ? ` by <@${by}>` : ""}.\n${perms.length ? `⚠️ It has: **${perms.slice(0, 8).join(", ")}**` : "It has no dangerous permissions."}`, perms.length ? BRAND.warning : BRAND.info);
  await sendLog(member.guild, "security", e);
  if (by !== member.guild.ownerId) await (await member.guild.fetchOwner().catch(() => null))?.send({ embeds: [e.setTitle(`🤖 A bot was added to ${member.guild.name}`)] }).catch(() => undefined);
}

async function cleanName(member: GuildMember, cfg: GuildConfig) {
  const why = badName(member.displayName, cfg.automod.words.words);
  if (!why || !member.manageable || isStaff(member, cfg)) return;
  const readable = member.displayName.normalize("NFKD").replace(/[̀-ͯ҉]/g, "").replace(/discord\S*|https?:\/\/\S+/gi, "").replace(/[^\p{L}\p{N} _.-]/gu, "").trim();
  const nick = why !== "blocked word" && readable.length >= 2 ? readable.slice(0, 32) : `member-${member.id.slice(-4)}`;
  await member.setNickname(nick, `MOTH name cleaner: ${why}`).catch(() => undefined);
}
export async function autoMemberUpdate(oldM: GuildMember | PartialGuildMember, newM: GuildMember) {
  const cfg = await getGuildConfig(newM.guild.id);
  if (cfg.auto.nameCleaner && oldM.displayName !== newM.displayName) await cleanName(newM, cfg);
  if (cfg.auto.boostThanks && !oldM.premiumSince && newM.premiumSince) {
    const ch = (cfg.welcome.channelId && newM.guild.channels.cache.get(cfg.welcome.channelId)) || newM.guild.systemChannel;
    if (ch?.isTextBased() && "send" in ch) await ch.send({ content: `<@${newM.id}>`, embeds: [brandEmbed("💎 Thank you for boosting!", `<@${newM.id}> just boosted **${newM.guild.name}** — we're now on **${newM.guild.premiumSubscriptionCount ?? 0}** boosts. You're amazing.`).setThumbnail(newM.displayAvatarURL({ size: 128 }))], allowedMentions: { users: [newM.id] } }).catch(() => undefined);
  }
}

async function altCheck(member: GuildMember) {
  const g = member.guild;
  if (!g.members.me?.permissions.has(PermissionFlagsBits.BanMembers)) return;
  let c = banCache.get(g.id);
  if (!c || Date.now() - c.at > 30 * 60_000) {
    const bans = await g.bans.fetch({ limit: 1000 }).catch(() => null);
    c = { at: Date.now(), list: [...(bans?.values() ?? [])].map((b) => ({ id: b.user.id, name: foldName(b.user.globalName ?? b.user.username), avatar: b.user.avatar })) };
    banCache.set(g.id, c);
  }
  const me = foldName(member.user.globalName ?? member.user.username);
  const hit = c.list.find((b) => (b.avatar && b.avatar === member.user.avatar) || (me.length >= 4 && similarity(me, b.name) >= 0.85));
  if (!hit) return;
  await sendLog(g, "security", brandEmbed("🕵️ Possible ban evasion", `<@${member.id}> (${member.user.username}, account made <t:${Math.floor(member.user.createdTimestamp / 1000)}:R>) looks like banned user <@${hit.id}> — ${hit.avatar && hit.avatar === member.user.avatar ? "same avatar" : "near-identical name"}.\nNo action taken; check before acting.`, BRAND.warning));
}

// ═════════ Server guards ═════════

export async function webhookGuard(channel: NonThreadGuildBasedChannel) {
  const g = channel.guild;
  const cfg = await getGuildConfig(g.id);
  if (!cfg.auto.webhookGuard || !g.members.me?.permissions.has([PermissionFlagsBits.ViewAuditLog, PermissionFlagsBits.ManageWebhooks])) return;
  const logs = await g.fetchAuditLogs({ type: AuditLogEvent.WebhookCreate, limit: 3 }).catch(() => null);
  const e = logs?.entries.find((x) => Date.now() - x.createdTimestamp < 15_000);
  if (!e?.executorId || e.executorId === g.ownerId || e.executorId === g.client.user.id) return;
  const who = await g.members.fetch(e.executorId).catch(() => null);
  if (who?.permissions.has(PermissionFlagsBits.Administrator)) return;
  const hooks = "fetchWebhooks" in channel ? await (channel as TextChannel).fetchWebhooks().catch(() => null) : null;
  const hook = hooks?.find((h) => h.id === e.targetId);
  if (!hook) return;
  await hook.delete("MOTH webhook guard: created by a non-admin").catch(() => undefined);
  await sendLog(g, "security", brandEmbed("🪝 Webhook removed", `<@${e.executorId}> created webhook **${hook.name}** in <#${channel.id}>. Webhooks can post as anyone, so only admins may create them — it was deleted.`, BRAND.warning));
}

export async function everyoneGuard(before: Role, after: Role) {
  if (after.id !== after.guild.id) return;
  const gained = after.permissions.bitfield & ~before.permissions.bitfield & DANGEROUS;
  if (!gained) return;
  const cfg = await getGuildConfig(after.guild.id);
  if (!cfg.auto.everyoneGuard) return;
  const logs = await after.guild.fetchAuditLogs({ type: AuditLogEvent.RoleUpdate, limit: 3 }).catch(() => null);
  const by = logs?.entries.find((x) => x.targetId === after.id && Date.now() - x.createdTimestamp < 15_000)?.executorId;
  if (by === after.guild.ownerId) return;
  await after.setPermissions(before.permissions, "MOTH: @everyone must never get dangerous permissions").catch(() => undefined);
  await sendLog(after.guild, "security", brandEmbed("🛡️ Blocked a dangerous @everyone change", `${by ? `<@${by}>` : "Someone"} gave **@everyone**: ${permNames(gained).join(", ")}. That would let every member (and raider) use it — MOTH reverted it.`, BRAND.danger));
}

export async function eventStarted(before: GuildScheduledEvent | PartialGuildScheduledEvent | null, after: GuildScheduledEvent) {
  if (after.status !== GuildScheduledEventStatus.Active || before?.status === GuildScheduledEventStatus.Active || !after.guild) return;
  const g = after.guild;
  const cfg = await getGuildConfig(g.id);
  if (!cfg.auto.eventAnnouncer) return;
  const ch = (cfg.auto.eventChannelId && g.channels.cache.get(cfg.auto.eventChannelId)) || g.channels.cache.find((c) => c.type === ChannelType.GuildText && /event|announce/i.test(c.name) && c.permissionsFor(g.members.me!)?.has(PermissionFlagsBits.SendMessages));
  if (!ch?.isTextBased() || !("send" in ch)) return;
  const subs = await after.fetchSubscribers({ limit: 50 }).catch(() => null);
  const ids = [...(subs?.keys() ?? [])];
  await ch.send({
    content: ids.length ? `${ids.map((id) => `<@${id}>`).join(" ")}` : undefined,
    embeds: [brandEmbed(`🔴 Live now: ${after.name}`, `${after.description?.slice(0, 500) ?? ""}\n\n${after.channelId ? `Join in <#${after.channelId}>` : after.entityMetadata?.location ? `📍 ${after.entityMetadata.location}` : ""}`).setURL(after.url).setImage(after.coverImageURL({ size: 1024 }) ?? null)],
    allowedMentions: { users: ids },
  }).catch(() => undefined);
}

// ═════════ Tickets ═════════

export async function ticketOpened(guild: Guild, t: typeof tickets.$inferSelect, staffRoleIds: string[], text: string, channel: TextChannel) {
  const cfg = await getGuildConfig(guild.id);
  if (cfg.auto.ticketAutoPriority) {
    const p = priorityFor(text);
    if (p && (t.priority === "normal" || t.priority === "low" || (p === "urgent" && t.priority === "high"))) {
      await getDb().update(tickets).set({ priority: p }).where(eq(tickets.id, t.id));
      await channel.send({ embeds: [brandEmbed(undefined, `${p === "urgent" ? "🔴" : "🟠"} Marked **${p}** automatically from what was described.`)] }).catch(() => undefined);
    }
  }
  if (cfg.auto.ticketAutoAssign) {
    const members = new Map<string, GuildMember>();
    for (const r of staffRoleIds) for (const m of guild.roles.cache.get(r)?.members.values() ?? []) if (!m.user.bot) members.set(m.id, m);
    if (!members.size) return;
    const load = await getDb().select({ id: tickets.claimedById, n: sql<number>`count(*)::int` }).from(tickets).where(and(eq(tickets.guildId, guild.id), eq(tickets.status, "open"), isNotNull(tickets.claimedById))).groupBy(tickets.claimedById);
    const pick = [...members.values()].sort((a, b) => (load.find((x) => x.id === a.id)?.n ?? 0) - (load.find((x) => x.id === b.id)?.n ?? 0) || Math.random() - 0.5)[0];
    await getDb().update(tickets).set({ claimedById: pick.id, assigneeIds: [pick.id] }).where(eq(tickets.id, t.id));
    await channel.send({ content: `<@${pick.id}>`, embeds: [brandEmbed(undefined, `🙋 Assigned to <@${pick.id}> automatically.`)], allowedMentions: { users: [pick.id] } }).catch(() => undefined);
  }
}

/** Ticket opener wrote something: raise the priority if it sounds serious. */
export async function ticketMessage(message: Message<true>, t: typeof tickets.$inferSelect) {
  if (message.author.id !== t.openerId || t.priority === "urgent") return;
  const cfg = await getGuildConfig(message.guildId);
  if (!cfg.auto.ticketAutoPriority) return;
  const p = priorityFor(message.content);
  if (!p || (p === "high" && t.priority === "high")) return;
  await getDb().update(tickets).set({ priority: p }).where(eq(tickets.id, t.id));
  await message.channel.send({ embeds: [brandEmbed(undefined, `${p === "urgent" ? "🔴" : "🟠"} Priority raised to **${p}** automatically.`)] }).catch(() => undefined);
}

/** Every few minutes: ping staff on waiting tickets, nudge silent members, close abandoned ones. */
export async function ticketSweep(guild: Guild) {
  const cfg = await getGuildConfig(guild.id);
  const a = cfg.auto;
  const db = getDb();
  if (a.ticketSla) {
    const due = new Date(Date.now() - a.ticketSlaMinutes * 60_000);
    const waiting = await db.select().from(tickets).where(and(eq(tickets.guildId, guild.id), eq(tickets.status, "open"), isNull(tickets.firstResponseAt), lt(tickets.createdAt, due), lt(tickets.slaStage, 2))).limit(10);
    for (const t of waiting) {
      const age = Date.now() - t.createdAt.getTime();
      const stage = age > a.ticketSlaMinutes * 4 * 60_000 ? 2 : 1;
      if (stage <= t.slaStage) continue;
      const ch = t.channelId ? guild.channels.cache.get(t.channelId) as TextChannel | undefined : undefined;
      if (!ch) continue;
      const [panel] = t.panelId ? await db.select().from(ticketPanels).where(eq(ticketPanels.id, t.panelId)) : [];
      const roles = stage === 1 ? [...new Set([...(panel?.staffRoleIds ?? []), ...(panel?.categories.find((c) => c.id === t.categoryId)?.staffRoleIds ?? [])])] : cfg.moderation.moderatorRoleIds;
      const ping = stage === 2 && !roles.length ? `<@${guild.ownerId}>` : roles.map((r) => `<@&${r}>`).join(" ");
      await ch.send({ content: ping || undefined, embeds: [brandEmbed(stage === 1 ? "⏰ Waiting for staff" : "🚨 Still no reply", `This ticket has been waiting **${Math.round(age / 60_000)} min** without a staff reply.`, BRAND.warning)], allowedMentions: { roles, users: stage === 2 && !roles.length ? [guild.ownerId] : [] } }).catch(() => undefined);
      await db.update(tickets).set({ slaStage: stage }).where(eq(tickets.id, t.id));
    }
  }
  if (a.ticketNudge) {
    const day = new Date(Date.now() - 86_400_000);
    const quiet = await db.select().from(tickets).where(and(eq(tickets.guildId, guild.id), eq(tickets.status, "open"), isNotNull(tickets.firstResponseAt), lt(tickets.lastActivityAt, day))).limit(10);
    for (const t of quiet) {
      const ch = t.channelId ? guild.channels.cache.get(t.channelId) as TextChannel | undefined : undefined;
      if (!ch) continue;
      if (!t.nudgedAt) {
        const [last] = [...(await ch.messages.fetch({ limit: 5 }).catch(() => new Map())).values()].filter((m) => !m.author.bot);
        if (!last || last.author.id === t.openerId) continue; // waiting on staff, not the member
        await ch.send({ content: `<@${t.openerId}>`, embeds: [brandEmbed("👋 Still need help?", "Staff replied a while ago. Reply here if you still need anything — otherwise this ticket closes automatically in 24 hours.")], allowedMentions: { users: [t.openerId] } }).catch(() => undefined);
        await db.update(tickets).set({ nudgedAt: new Date() }).where(eq(tickets.id, t.id));
      } else if (t.nudgedAt < day && t.lastActivityAt <= t.nudgedAt && guild.members.me) {
        const { closeTicket } = await import("./tickets.js");
        await closeTicket(guild.members.me, t.id, "No reply after a reminder").catch(() => undefined);
      }
    }
  }
}

/** DM the member a 1–5 star rating after their ticket closes. */
export async function askRating(guild: Guild, t: typeof tickets.$inferSelect) {
  const cfg = await getGuildConfig(guild.id);
  if (!cfg.auto.ticketRating || !t.firstResponseAt) return;
  const user = await guild.client.users.fetch(t.openerId).catch(() => null);
  await user?.send({
    embeds: [brandEmbed(`How did we do? · ${guild.name}`, `Your ticket #${t.number} (${t.categoryLabel ?? "support"}) was closed. How happy are you with the help you got?`)],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents([1, 2, 3, 4, 5].map((n) => new ButtonBuilder().setCustomId(cid("rate", t.id, n)).setLabel("★".repeat(n)).setStyle(n >= 4 ? ButtonStyle.Success : n <= 2 ? ButtonStyle.Danger : ButtonStyle.Secondary)))],
  }).catch(() => undefined);
}
export async function handleRating(i: Interaction): Promise<boolean> {
  if (!i.isButton() || i.inGuild() || !i.customId.startsWith("moth:rate:")) return false;
  const [, , id, n] = i.customId.split(":");
  const stars = Math.min(5, Math.max(1, Number(n) || 0));
  await getDb().update(tickets).set({ rating: stars }).where(and(eq(tickets.id, id), eq(tickets.openerId, i.user.id)));
  await i.update({ embeds: [brandEmbed("Thanks for the feedback!", `You rated it ${"★".repeat(stars)}${"☆".repeat(5 - stars)}.`)], components: [] }).catch(() => undefined);
  return true;
}

// ═════════ Housekeeping ═════════

export async function unverifiedSweep(guild: Guild) {
  const cfg = await getGuildConfig(guild.id);
  const v = cfg.verification;
  if (!cfg.auto.unverifiedKick || !v.enabled || !v.verifiedRoleId || !guild.roles.cache.has(v.verifiedRoleId) || !guild.members.me?.permissions.has(PermissionFlagsBits.KickMembers)) return;
  const cutoff = Date.now() - cfg.auto.unverifiedKickHours * 3_600_000;
  const stale = guild.members.cache.filter((m) => !m.user.bot && !m.roles.cache.has(v.verifiedRoleId!) && (m.joinedTimestamp ?? Date.now()) < cutoff && m.kickable).first(25);
  for (const m of stale) {
    await m.send({ embeds: [brandEmbed(`You were removed from ${guild.name}`, `You didn't verify within ${cfg.auto.unverifiedKickHours} hours. You're welcome to rejoin any time — just press Verify when you do.`)] }).catch(() => undefined);
    await m.kick("Didn't verify in time").catch(() => undefined);
  }
  if (stale.length) await sendLog(guild, "general", brandEmbed("🧹 Unverified members removed", `${stale.length} member(s) didn't verify within ${cfg.auto.unverifiedKickHours}h and were kicked (they can rejoin).`));
}

const alone = new Map<string, number>(); // guild:user → since
export async function lonelyVoiceSweep(guild: Guild) {
  const cfg = await getGuildConfig(guild.id);
  if (!cfg.auto.lonelyVoice) return;
  const seen = new Set<string>();
  for (const ch of guild.channels.cache.values()) {
    if (!ch.isVoiceBased() || ch.id === guild.afkChannelId) continue;
    const humans = ch.members.filter((m) => !m.user.bot);
    if (humans.size !== 1) continue;
    const m = humans.first()!;
    const k = `${guild.id}:${m.id}`;
    seen.add(k);
    if (!m.voice.selfDeaf && !m.voice.deaf) { alone.delete(k); continue; }
    const since = alone.get(k) ?? Date.now();
    alone.set(k, since);
    if (Date.now() - since > 30 * 60_000) { await m.voice.disconnect("Alone and deafened for 30 minutes").catch(() => undefined); alone.delete(k); }
  }
  for (const k of alone.keys()) if (k.startsWith(guild.id) && !seen.has(k)) alone.delete(k);
}

export async function inviteCleanup(guild: Guild) {
  const cfg = await getGuildConfig(guild.id);
  if (!cfg.auto.inviteCleanup || !guild.members.me?.permissions.has(PermissionFlagsBits.ManageGuild)) return;
  const invs = await guild.invites.fetch().catch(() => null);
  let n = 0;
  for (const inv of invs?.values() ?? []) {
    if (inv.uses || !inv.createdTimestamp || Date.now() - inv.createdTimestamp < 30 * 86_400_000 || inv.inviterId === guild.ownerId || inv.inviterId === guild.client.user.id) continue;
    await inv.delete("Unused for 30 days").then(() => n++).catch(() => undefined);
  }
  if (n) await sendLog(guild, "general", brandEmbed("🧹 Invite cleanup", `Deleted ${n} invite link(s) nobody used in 30 days.`));
}

/** Monday digest for the owner: growth, activity, moderation, support, backups, and channels nobody uses. */
export async function weeklyReport(guild: Guild) {
  const cfg = await getGuildConfig(guild.id);
  if (!cfg.auto.weeklyReport) return;
  const db = getDb();
  const week = new Date(Date.now() - 7 * 86_400_000), twoWeeks = new Date(Date.now() - 14 * 86_400_000);
  const sum = async (from: Date, to: Date) => (await db.select({ m: sql<number>`coalesce(sum(${analyticsHourly.messages}),0)::int`, j: sql<number>`coalesce(sum(${analyticsHourly.joins}),0)::int`, l: sql<number>`coalesce(sum(${analyticsHourly.leaves}),0)::int` }).from(analyticsHourly).where(and(eq(analyticsHourly.guildId, guild.id), gte(analyticsHourly.hour, from), lt(analyticsHourly.hour, to))))[0];
  const [now, prev] = await Promise.all([sum(week, new Date()), sum(twoWeeks, week)]);
  const top = await db.select({ id: channelActivity.channelId, n: sql<number>`sum(${channelActivity.messages})::int` }).from(channelActivity).where(and(eq(channelActivity.guildId, guild.id), gte(channelActivity.day, week))).groupBy(channelActivity.channelId).orderBy(desc(sql`2`)).limit(5);
  const cases = await db.select({ type: modCases.type, n: sql<number>`count(*)::int` }).from(modCases).where(and(eq(modCases.guildId, guild.id), gte(modCases.createdAt, week))).groupBy(modCases.type);
  const [tk] = await db.select({ opened: sql<number>`count(*)::int`, closed: sql<number>`count(*) filter (where ${tickets.status} <> 'open')::int`, first: sql<number | null>`avg(extract(epoch from ${tickets.firstResponseAt} - ${tickets.createdAt}))`, rating: sql<number | null>`avg(${tickets.rating})` }).from(tickets).where(and(eq(tickets.guildId, guild.id), gte(tickets.createdAt, week)));
  const [bk] = await db.select({ n: sql<number>`count(*) filter (where not ${memberBackups.revoked})::int` }).from(memberBackups).where(eq(memberBackups.guildId, guild.id));
  const trend = (a: number, b: number) => (b ? `${a >= b ? "▲" : "▼"} ${Math.abs(Math.round(((a - b) / b) * 100))}%` : "");
  const e = brandEmbed(`📊 Your week in ${guild.name}`, `**${guild.memberCount.toLocaleString()} members** · +${now.j} joined, −${now.l} left`)
    .addFields(
      { name: "💬 Messages", value: `${now.m.toLocaleString()} ${trend(now.m, prev.m)}`, inline: true },
      { name: "🛡️ Mod actions", value: cases.length ? cases.map((c) => `${c.n} ${c.type}`).join(", ") : "none needed", inline: true },
      { name: "🎫 Tickets", value: tk.opened ? `${tk.opened} opened · ${tk.closed} closed${tk.first ? ` · first reply ~${Math.round(Number(tk.first) / 60)} min` : ""}${tk.rating ? ` · ${Number(tk.rating).toFixed(1)}★` : ""}` : "none", inline: false },
      { name: "🔥 Busiest channels", value: top.length ? top.map((t) => `<#${t.id}> · ${t.n}`).join("\n") : "—", inline: true },
      { name: "🛟 Backed up members", value: `${bk?.n ?? 0} can be pulled back`, inline: true },
    );
  if (cfg.auto.inactiveChannels) {
    const active = new Set((await db.select({ id: channelActivity.channelId }).from(channelActivity).where(and(eq(channelActivity.guildId, guild.id), gte(channelActivity.day, new Date(Date.now() - 30 * 86_400_000)))).groupBy(channelActivity.channelId)).map((r) => r.id));
    const dead = guild.channels.cache.filter((c) => c.type === ChannelType.GuildText && !active.has(c.id) && !/log|rule|verify|announce|welcome|ticket|transcript|info|faq|start|role|staff|mod|admin/i.test(c.name) && Date.now() - c.createdTimestamp > 30 * 86_400_000).first(8);
    if (dead.length) e.addFields({ name: "🕸️ No messages in 30 days", value: `${dead.map((c) => `<#${c.id}>`).join(" ")}\nConsider merging or archiving them.` });
  }
  e.setFooter({ text: "Weekly report · turn off on the dashboard → Features" });
  const ch = cfg.auto.reportChannelId ? guild.channels.cache.get(cfg.auto.reportChannelId) : null;
  if (ch?.isTextBased() && "send" in ch) await ch.send({ embeds: [e] }).catch(() => undefined);
  else await (await guild.fetchOwner().catch(() => null))?.send({ embeds: [e] }).catch(() => undefined);
}

// ═════════ Buttons ═════════

export const autoComponents: ComponentHandler = {
  prefix: "auto",
  async handle(i, [action, id]) {
    if (action !== "solved") return;
    const th = i.guild.channels.cache.get(id) as ThreadChannel | undefined;
    if (!th) return respond(i, { content: "That post is gone.", ephemeral: true });
    if (i.user.id !== th.ownerId && !i.member.permissions.has(PermissionFlagsBits.ManageThreads)) return respond(i, { content: "Only the person who made the post can mark it solved.", ephemeral: true });
    await i.deferUpdate();
    const forum = th.parent as ForumChannel | null;
    const tag = forum?.availableTags.find((t) => /solved|resolved|answered|fixed/i.test(t.name));
    if (tag && !th.appliedTags.includes(tag.id)) await th.setAppliedTags([...th.appliedTags.slice(0, 4), tag.id]).catch(() => undefined);
    if (!th.name.startsWith("✅")) await th.setName(`✅ ${th.name}`.slice(0, 100)).catch(() => undefined);
    await i.message?.edit({ content: `✅ Marked solved by <@${i.user.id}>. This post is now closed.`, components: [] }).catch(() => undefined);
    await th.setLocked(true).catch(() => undefined);
    await th.setArchived(true).catch(() => undefined);
  },
};

export function autoLogError(err: unknown) { log.debug({ err }, "automation failed"); }
