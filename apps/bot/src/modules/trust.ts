import { PermissionFlagsBits, type Guild, type GuildMember, type Message, type PartialGuildMember } from "discord.js";
import { and, eq, gte, ne, sql } from "drizzle-orm";
import { computeReputation, detectScam, getDb, getGuildConfig, impersonates, memberLevels, modCases, publishEvent, securityEvents, type Reputation } from "@moth/core";
import { safeFetch } from "../lib/http.js";
import { brandEmbed, BRAND } from "../lib/embeds.js";
import { sendLog } from "../lib/logs.js";
import { executeModAction } from "./moderation.js";
import { log } from "../context.js";

/**
 * Trust & safety: scam-link radar, staff impersonation, member reputation.
 */

// ───────── Phishing list (public, refreshed daily) ─────────
const LIST_URL = "https://raw.githubusercontent.com/nikolaischunk/discord-phishing-links/main/domain-list.json";
let phishing = new Set<string>();
let listAt = 0;
export async function refreshPhishingList() {
  try {
    const res = await safeFetch(LIST_URL, { maxBytes: 8_000_000, timeoutMs: 30_000, accept: "application/json" });
    const domains = (JSON.parse(res.text) as { domains?: string[] }).domains ?? [];
    if (domains.length > 1000) { phishing = new Set(domains.map((d) => d.toLowerCase())); listAt = Date.now(); log.info({ domains: phishing.size }, "phishing list loaded"); }
  } catch (err) { log.warn({ err }, "phishing list refresh failed (look-alike detection still works)"); }
}
export const phishingSet = () => phishing;
export const phishingListInfo = () => ({ domains: phishing.size, updatedAt: listAt ? new Date(listAt).toISOString() : null });

// ───────── Reputation ─────────
const repCache = new Map<string, { rep: Reputation; at: number }>();
export async function reputationOf(member: GuildMember): Promise<Reputation> {
  const key = `${member.guild.id}:${member.id}`;
  const hit = repCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.rep;
  const cfg = await getGuildConfig(member.guild.id);
  const db = getDb();
  const [[lv], [cases]] = await Promise.all([
    db.select().from(memberLevels).where(and(eq(memberLevels.guildId, member.guild.id), eq(memberLevels.userId, member.id))),
    db.select({
      warnings: sql<number>`count(*) filter (where ${modCases.type} = 'warn' and ${modCases.active} and ${modCases.createdAt} > now() - make_interval(days => ${cfg.moderation.warnExpiryDays || 3650}))::int`,
      serious: sql<number>`count(*) filter (where ${modCases.type} in ('timeout','kick','ban'))::int`,
    }).from(modCases).where(and(eq(modCases.guildId, member.guild.id), eq(modCases.targetId, member.id))),
  ]);
  const rep = computeReputation({
    accountAgeDays: (Date.now() - member.user.createdTimestamp) / 86_400_000,
    memberDays: member.joinedTimestamp ? (Date.now() - member.joinedTimestamp) / 86_400_000 : 0,
    messages: lv?.messages ?? 0, voiceMinutes: lv?.voiceMinutes ?? 0,
    activeWarnings: cases?.warnings ?? 0, seriousCases: cases?.serious ?? 0,
    verified: !!cfg.verification.verifiedRoleId && member.roles.cache.has(cfg.verification.verifiedRoleId),
    boosting: !!member.premiumSince,
  }, cfg.reputation.trustedAt);
  repCache.set(key, { rep, at: Date.now() });
  return rep;
}

/** Daily: give/remove the trusted role. */
export async function syncTrustedRoles(guild: Guild) {
  const cfg = await getGuildConfig(guild.id);
  const roleId = cfg.reputation.enabled ? cfg.reputation.trustedRoleId : null;
  const role = roleId ? guild.roles.cache.get(roleId) : null;
  if (!role?.editable) return;
  const active = await getDb().select({ userId: memberLevels.userId }).from(memberLevels).where(and(eq(memberLevels.guildId, guild.id), gte(memberLevels.messages, 20)));
  const ids = active.map((a) => a.userId);
  for (let i = 0; i < ids.length; i += 100) {
    const members = await guild.members.fetch({ user: ids.slice(i, i + 100) }).catch(() => null);
    for (const m of members?.values() ?? []) {
      if (m.user.bot) continue;
      const rep = await reputationOf(m);
      if (rep.tier === "trusted" && !m.roles.cache.has(role.id)) await m.roles.add(role, "Reputation: trusted").catch(() => undefined);
      if (rep.tier !== "trusted" && m.roles.cache.has(role.id)) await m.roles.remove(role, "Reputation dropped").catch(() => undefined);
    }
  }
}

// ───────── Scam radar ─────────
/** Returns true when the message was removed as a scam. */
export async function checkScam(message: Message<true>): Promise<boolean> {
  if (message.author.bot || !message.member || !message.content) return false;
  const cfg = await getGuildConfig(message.guildId);
  if (!cfg.security.enabled || !cfg.security.scam.enabled) return false;
  if (message.member.permissions.has(PermissionFlagsBits.ManageMessages)) return false;
  if (!/https?:\/\/|\.(gift|com|gg|ru|xyz|top|click|link|icu|site|live|online)\b|nitro|@everyone|@here|skins|robux|reported/i.test(message.content)) return false;
  const rep = cfg.reputation.enabled ? await reputationOf(message.member) : null;
  const verdict = detectScam(message.content, phishing, { lowTrust: rep?.tier === "new" });
  if (!verdict) return false;
  await message.delete().catch(() => undefined);
  const guild = message.guild;
  // A trusted member suddenly posting scams has almost certainly been hacked — always pause them.
  let action: string = verdict.level === "scam" ? cfg.security.scam.action : "delete";
  if (verdict.level === "scam" && rep?.tier === "trusted" && action !== "ban") action = "timeout";
  const explanation = { summary: `Scam detected: ${verdict.reasons.join("; ")}`, reasons: verdict.reasons, domains: verdict.domains, reputation: rep?.score };
  if (action === "timeout" || action === "kick" || action === "ban") {
    await executeModAction({ guild, target: message.member, moderator: guild.client.user, type: action as "timeout", durationMs: action === "timeout" ? cfg.security.scam.timeoutMinutes * 60_000 : null, automated: true, reason: `Scam link — ${verdict.reasons[0]}`, explanation }).catch(() => undefined);
  }
  await getDb().insert(securityEvents).values({ guildId: guild.id, type: verdict.level === "scam" ? "scam_link" : "suspicious_link", severity: verdict.level === "scam" ? "high" : "medium", summary: `${message.author.username}: ${verdict.reasons.join("; ")}`, details: explanation, actionTaken: action, userId: message.author.id }).catch(() => undefined);
  await publishEvent("security.event", guild.id, { type: "scam_link" }).catch(() => undefined);
  await sendLog(guild, "security", brandEmbed(verdict.level === "scam" ? "🎣 Scam message removed" : "⚠️ Suspicious link removed", `<@${message.author.id}> in <#${message.channelId}>\n**Why:** ${verdict.reasons.join("; ")}\n**Action:** ${action}${rep ? `\n**Reputation:** ${rep.score}/100 (${rep.tier})` : ""}${rep?.tier === "trusted" ? "\n\nThis is a long-standing member — their account was probably hacked." : ""}\n\`\`\`${message.content.slice(0, 500).replace(/`/g, "ˋ")}\`\`\``, verdict.level === "scam" ? BRAND.danger : BRAND.warning));
  if (verdict.level === "suspicious") await message.author.send(`Your message in **${guild.name}** was removed because it looked like a scam link. If it wasn't, ask a moderator — links unlock as you become a regular member.`).catch(() => undefined);
  return true;
}

/** On join: was this person caught posting scams in another server on this MOTH? */
export async function crossServerCheck(member: GuildMember) {
  const cfg = await getGuildConfig(member.guild.id);
  if (!cfg.security.enabled || !cfg.security.scam.crossServer) return;
  const hits = await getDb().select({ guildId: securityEvents.guildId, summary: securityEvents.summary, at: securityEvents.createdAt }).from(securityEvents)
    .where(and(eq(securityEvents.userId, member.id), eq(securityEvents.type, "scam_link"), ne(securityEvents.guildId, member.guild.id), gte(securityEvents.createdAt, new Date(Date.now() - 30 * 86_400_000)))).limit(3);
  if (!hits.length) return;
  await sendLog(member.guild, "security", brandEmbed("🎣 Known scammer joined", `<@${member.id}> \`${member.user.username}\` posted scam links in ${hits.length} other server(s) using MOTH in the last 30 days.\n${hits.map((h) => `• <t:${Math.floor(h.at.getTime() / 1000)}:R> — ${h.summary.slice(0, 120)}`).join("\n")}`, BRAND.danger).setThumbnail(member.user.displayAvatarURL()));
  await getDb().insert(securityEvents).values({ guildId: member.guild.id, type: "known_scammer_joined", severity: "high", summary: `${member.user.username} has scam history in other servers`, details: { hits: hits.length }, userId: member.id }).catch(() => undefined);
}

// ───────── Impersonation ─────────
function staffNames(guild: Guild): string[] {
  const staff = guild.members.cache.filter((m) => m.id === guild.ownerId || m.user.bot || m.permissions.any([PermissionFlagsBits.Administrator, PermissionFlagsBits.ManageGuild, PermissionFlagsBits.ModerateMembers, PermissionFlagsBits.KickMembers]));
  return [...new Set([...staff.values()].flatMap((m) => [m.displayName, m.user.username, m.user.globalName ?? ""]).filter((n) => n.length >= 3))];
}

export async function checkImpersonation(member: GuildMember | PartialGuildMember) {
  if (member.partial || member.user.bot || member.id === member.guild.ownerId) return;
  const cfg = await getGuildConfig(member.guild.id);
  if (!cfg.security.enabled || cfg.security.impersonation === "off") return;
  if (member.permissions.any([PermissionFlagsBits.Administrator, PermissionFlagsBits.ManageGuild, PermissionFlagsBits.ModerateMembers, PermissionFlagsBits.KickMembers])) return;
  const others = staffNames(member.guild).filter((n) => n !== member.user.username);
  const why = impersonates(member.displayName, others) ?? impersonates(member.user.globalName ?? "", others);
  if (!why) return;
  let action = "flagged";
  if (cfg.security.impersonation === "rename" && member.manageable) {
    await member.setNickname(`Member ${member.id.slice(-4)}`.slice(0, 32), `Impersonation: ${why}`).catch(() => undefined);
    action = "renamed";
  }
  await sendLog(member.guild, "security", brandEmbed("🎭 Possible impersonation", `<@${member.id}> \`${member.user.username}\` — name “${member.displayName}” ${why}.\n**Action:** ${action}`, BRAND.warning).setThumbnail(member.user.displayAvatarURL()));
  await getDb().insert(securityEvents).values({ guildId: member.guild.id, type: "impersonation", severity: "medium", summary: `${member.user.username}: ${why}`, details: { name: member.displayName }, actionTaken: action, userId: member.id }).catch(() => undefined);
}

/** Members' automod treatment by reputation: trusted skip filters, new members can't post links. */
export async function reputationGate(message: Message<true>): Promise<"skip-filters" | "block-link" | null> {
  if (!message.member) return null;
  const cfg = await getGuildConfig(message.guildId);
  if (!cfg.reputation.enabled) return null;
  const rep = await reputationOf(message.member);
  if (rep.tier === "trusted" && cfg.reputation.trustedSkipFilters) return "skip-filters";
  if (rep.tier === "new" && cfg.reputation.limitNewMembers && /https?:\/\//i.test(message.content) && !message.member.permissions.has(PermissionFlagsBits.ManageMessages)) return "block-link";
  return null;
}

