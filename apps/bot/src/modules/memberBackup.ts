import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits,
  type Guild, type GuildMember, type PartialGuildMember,
} from "discord.js";
import { and, desc, eq, inArray, lt, or, isNull, sql } from "drizzle-orm";
import {
  decryptSecret, encryptSecret, getDb, getGuildConfig, guilds, memberBackups, memberPulls, OAuthRevokedError, refreshDiscordToken, sleep,
  selectForPull, mapRoles, pullOptionsSchema, PULL_DELAY_MS, estimatePullSeconds, type PullOptions,
} from "@moth/core";
import { brandEmbed, BRAND } from "../lib/embeds.js";
import { env } from "../env.js";
import { log } from "../context.js";

/**
 * Member backup & pull: members who verified with Discord sign-in granted
 * "join servers for you". The owner can pull them into any server MOTH is in
 * — a replacement after a nuke, a new community, or back into this one.
 */

type Pull = typeof memberPulls.$inferSelect;
type Backup = typeof memberBackups.$inferSelect;
const key = (r: Pick<Backup, "guildId" | "userId">) => and(eq(memberBackups.guildId, r.guildId), eq(memberBackups.userId, r.userId));

/** Live control for running pulls, by target guild. */
const control = new Map<string, { pullId: string; paused: boolean; cancelled: boolean }>();

const DANGEROUS = PermissionFlagsBits.Administrator | PermissionFlagsBits.ManageGuild | PermissionFlagsBits.ManageRoles | PermissionFlagsBits.ManageChannels
  | PermissionFlagsBits.BanMembers | PermissionFlagsBits.KickMembers | PermissionFlagsBits.ModerateMembers | PermissionFlagsBits.ManageMessages | PermissionFlagsBits.ManageWebhooks | PermissionFlagsBits.MentionEveryone;

const targetRoles = (g: Guild) => g.roles.cache.filter((r) => r.id !== g.id).map((r) => ({ id: r.id, name: r.name, managed: r.managed, editable: r.editable, dangerous: (r.permissions.bitfield & DANGEROUS) !== 0n }));

// ───────── Status ─────────

export async function latestPull(targetGuildId: string): Promise<Pull | null> {
  const [p] = await getDb().select().from(memberPulls).where(eq(memberPulls.targetGuildId, targetGuildId)).orderBy(desc(memberPulls.startedAt)).limit(1);
  return p ?? null;
}

/** Kept for the old dashboard shape. */
export async function pullStatus(guildId: string) {
  const p = await latestPull(guildId);
  return p && { id: p.id, running: p.status === "running" || p.status === "paused", paused: p.status === "paused", status: p.status, sourceGuildId: p.sourceGuildId, total: p.total, added: p.added, already: p.already, failed: p.failed, revoked: p.revoked, rolesRestored: p.rolesRestored, startedAt: p.startedAt.toISOString(), finishedAt: p.finishedAt?.toISOString(), error: p.error ?? undefined };
}

export async function backupCount(guildId: string) {
  const [r] = await getDb().select({ total: sql<number>`count(*)::int`, active: sql<number>`count(*) filter (where not ${memberBackups.revoked})::int` }).from(memberBackups).where(eq(memberBackups.guildId, guildId));
  return r;
}

/** How much of this server is backed up, and who isn't. */
export async function coverage(guild: Guild) {
  await guild.members.fetch().catch(() => undefined);
  const humans = guild.members.cache.filter((m) => !m.user.bot);
  const rows = await getDb().select({ userId: memberBackups.userId, revoked: memberBackups.revoked }).from(memberBackups).where(eq(memberBackups.guildId, guild.id));
  const ok = new Set(rows.filter((r) => !r.revoked).map((r) => r.userId));
  const inServer = humans.filter((m) => ok.has(m.id)).size;
  return { members: humans.size, backedUp: inServer, left: [...ok].filter((id) => !humans.has(id)).length, percent: humans.size ? Math.round((inServer / humans.size) * 100) : 0 };
}

// ───────── Preview & pull ─────────

async function sourceRows(sourceGuildId: string) {
  return getDb().select().from(memberBackups).where(eq(memberBackups.guildId, sourceGuildId));
}

export async function previewPull(target: Guild, sourceGuildId: string, raw: unknown) {
  const o = pullOptionsSchema.parse(raw ?? {});
  await target.members.fetch().catch(() => undefined);
  const rows = await sourceRows(sourceGuildId);
  const sel = selectForPull(rows, o, new Set(target.members.cache.keys()));
  const roles = targetRoles(target);
  const withRoles = o.restoreRoles ? sel.pull.filter((r) => mapRoles(r.roleNames, roles).length).length : 0;
  const unmatched = o.restoreRoles ? [...new Set(sel.pull.flatMap((r) => r.roleNames))].filter((n) => !roles.some((x) => x.name.toLowerCase() === n.toLowerCase())).slice(0, 20) : [];
  return { willAdd: sel.pull.length, already: sel.already, revoked: sel.revoked, filtered: sel.filtered, withRoles, unmatchedRoles: unmatched, seconds: estimatePullSeconds(sel.pull.length, o.speed), sample: sel.pull.slice(0, 8).map((r) => r.username) };
}

/** Starts pulling members backed up in `sourceGuildId` into `target`. Returns immediately. */
export async function startPull(target: Guild, sourceGuildId: string, raw: unknown = {}, actorId?: string): Promise<NonNullable<Awaited<ReturnType<typeof pullStatus>>>> {
  if (!env.DISCORD_CLIENT_SECRET) throw new Error("DISCORD_CLIENT_SECRET is missing from the bot's environment — run `sudo moth update` so the installer passes it through.");
  if (control.has(target.id)) throw new Error("A pull is already running into this server — pause or cancel it first.");
  if (!target.members.me?.permissions.has(PermissionFlagsBits.CreateInstantInvite)) throw new Error("MOTH needs the Create Invite permission in this server to add members.");
  const o = pullOptionsSchema.parse(raw ?? {});
  await target.members.fetch().catch(() => undefined);
  const rows = await sourceRows(sourceGuildId);
  if (!rows.length) throw new Error("No backed-up members for that server yet.");
  const sel = selectForPull(rows, o, new Set(target.members.cache.keys()));
  if (!sel.pull.length) throw new Error(sel.already ? "Everyone who matches is already in this server." : "No members match those filters.");
  const [src] = await getDb().select({ name: guilds.name }).from(guilds).where(eq(guilds.id, sourceGuildId));
  const [pull] = await getDb().insert(memberPulls).values({
    sourceGuildId, sourceName: src?.name ?? null, targetGuildId: target.id, targetName: target.name, actorId: actorId ?? null, options: o,
    total: sel.pull.length, already: sel.already, revoked: 0,
  }).returning();
  const ctl = { pullId: pull.id, paused: false, cancelled: false };
  control.set(target.id, ctl);
  void run(target, pull, sel.pull, o, src?.name ?? "your old server", ctl)
    .catch(async (err) => { await getDb().update(memberPulls).set({ status: "failed", error: (err as Error).message.slice(0, 500), finishedAt: new Date() }).where(eq(memberPulls.id, pull.id)); })
    .finally(() => control.delete(target.id));
  return (await pullStatus(target.id))!;
}

async function run(target: Guild, pull: Pull, rows: Backup[], o: PullOptions, fromName: string, ctl: { paused: boolean; cancelled: boolean }) {
  const db = getDb();
  const cfg = await getGuildConfig(target.id);
  const base = new Set<string>(o.giveRoleIds.filter((id) => target.roles.cache.get(id)?.editable));
  const vr = cfg.verification.verifiedRoleId ? target.roles.cache.get(cfg.verification.verifiedRoleId) : undefined;
  if (vr?.editable) base.add(vr.id);
  const roles = targetRoles(target);
  const c = { added: 0, already: pull.already, failed: 0, revoked: 0, rolesRestored: 0 };
  const flush = (extra: Partial<Pull> = {}) => db.update(memberPulls).set({ ...c, ...extra }).where(eq(memberPulls.id, pull.id));
  for (const [n, row] of rows.entries()) {
    while (ctl.paused && !ctl.cancelled) await sleep(1000);
    if (ctl.cancelled) { await flush({ status: "cancelled", finishedAt: new Date() }); return; }
    try {
      const access = await accessToken(row);
      const extra = o.restoreRoles ? mapRoles(row.roleNames, roles) : [];
      const give = [...new Set([...base, ...extra])];
      const member = await target.members.add(row.userId, { accessToken: access, roles: give, nick: o.restoreNicknames && row.nickname ? row.nickname.slice(0, 32) : undefined, fetchWhenExisting: true });
      if (member && member.joinedTimestamp && member.joinedTimestamp < pull.startedAt.getTime()) c.already++;
      else {
        c.added++;
        if (extra.length) c.rolesRestored++;
        if (o.dm && member) await member.send({ embeds: [brandEmbed(`Welcome to ${target.name}`, cfg.memberBackup.pullMessage.replace(/\{user\}/g, member.displayName).replace(/\{server\}/g, target.name).replace(/\{from\}/g, fromName), BRAND.info)] }).catch(() => undefined);
      }
      await db.update(memberBackups).set({ lastPulledAt: new Date() }).where(key(row));
    } catch (err) {
      if (err instanceof OAuthRevokedError || /invalid_grant|unauthori[sz]ed|40001|50025/i.test((err as Error).message)) {
        c.revoked++;
        await db.update(memberBackups).set({ revoked: true }).where(key(row));
      } else if (/30001|maximum number of guilds/i.test((err as Error).message)) {
        c.failed++; // they're in 100 servers already
      } else { c.failed++; log.debug({ err, user: row.userId }, "member pull failed"); }
    }
    if (n % 5 === 4) await flush({ status: ctl.paused ? "paused" : "running" });
    await sleep(PULL_DELAY_MS[o.speed]);
  }
  await flush({ status: "done", finishedAt: new Date() });
  log.info({ guild: target.id, ...c }, "member pull finished");
}

async function accessToken(row: Backup): Promise<string> {
  if (row.expiresAt.getTime() > Date.now() + 120_000) return decryptSecret(row.accessTokenEnc);
  const t = await refreshDiscordToken(env.DISCORD_CLIENT_ID, env.DISCORD_CLIENT_SECRET!, decryptSecret(row.refreshTokenEnc));
  await getDb().update(memberBackups).set({ accessTokenEnc: encryptSecret(t.access_token), refreshTokenEnc: encryptSecret(t.refresh_token), expiresAt: new Date(Date.now() + t.expires_in * 1000), checkedAt: new Date(), updatedAt: new Date() }).where(key(row));
  return t.access_token;
}

export async function controlPull(targetGuildId: string, action: "pause" | "resume" | "cancel") {
  const ctl = control.get(targetGuildId);
  if (!ctl) {
    // Not running in this process (e.g. after a restart) — close it off.
    const p = await latestPull(targetGuildId);
    if (p && (p.status === "running" || p.status === "paused")) await getDb().update(memberPulls).set({ status: "cancelled", finishedAt: new Date(), error: action === "cancel" ? null : "Stopped when MOTH restarted — start it again; members already added are skipped." }).where(eq(memberPulls.id, p.id));
    return pullStatus(targetGuildId);
  }
  if (action === "cancel") ctl.cancelled = true;
  else ctl.paused = action === "pause";
  await getDb().update(memberPulls).set({ status: action === "pause" ? "paused" : action === "resume" ? "running" : "cancelled" }).where(eq(memberPulls.id, ctl.pullId));
  return pullStatus(targetGuildId);
}

/** Pulls that were mid-run when MOTH stopped. */
export async function markInterruptedPulls() {
  await getDb().update(memberPulls).set({ status: "cancelled", finishedAt: new Date(), error: "Stopped when MOTH restarted — start it again; members already added are skipped." })
    .where(inArray(memberPulls.status, ["running", "paused"]));
}

// ───────── Keeping backups healthy ─────────

/** Refreshes tokens that are close to expiring and spots members who withdrew access. */
export async function checkBackups(guildId: string, max = 400): Promise<{ checked: number; ok: number; revoked: number; errors: number }> {
  if (!env.DISCORD_CLIENT_SECRET) throw new Error("DISCORD_CLIENT_SECRET is missing — run `sudo moth update`.");
  const soon = new Date(Date.now() + 2 * 86_400_000);
  const rows = await getDb().select().from(memberBackups)
    .where(and(eq(memberBackups.guildId, guildId), eq(memberBackups.revoked, false), or(lt(memberBackups.expiresAt, soon), isNull(memberBackups.checkedAt))))
    .orderBy(memberBackups.expiresAt).limit(max);
  const r = { checked: 0, ok: 0, revoked: 0, errors: 0 };
  for (const row of rows) {
    r.checked++;
    try {
      const t = await refreshDiscordToken(env.DISCORD_CLIENT_ID, env.DISCORD_CLIENT_SECRET, decryptSecret(row.refreshTokenEnc));
      await getDb().update(memberBackups).set({ accessTokenEnc: encryptSecret(t.access_token), refreshTokenEnc: encryptSecret(t.refresh_token), expiresAt: new Date(Date.now() + t.expires_in * 1000), checkedAt: new Date(), updatedAt: new Date() }).where(key(row));
      r.ok++;
    } catch (err) {
      if (err instanceof OAuthRevokedError || /invalid_grant/i.test((err as Error).message)) { r.revoked++; await getDb().update(memberBackups).set({ revoked: true, checkedAt: new Date() }).where(key(row)); }
      else r.errors++;
    }
    await sleep(700);
  }
  return r;
}

/** Daily: keep every server's backups usable. */
export async function freshenAllBackups(guildIds: string[]) {
  for (const id of guildIds) {
    const cfg = await getGuildConfig(id);
    if (!cfg.memberBackup.keepFresh) continue;
    const res = await checkBackups(id, 300).catch(() => null);
    if (res?.checked) log.info({ guild: id, ...res }, "member backups refreshed");
  }
}

// ───────── Tracking roles & nicknames ─────────

const snapshot = (m: GuildMember) => ({ roleNames: m.roles.cache.filter((r) => r.id !== m.guild.id && !r.managed).sort((a, b) => b.position - a.position).map((r) => r.name).slice(0, 40), nickname: m.nickname, avatar: m.user.avatar });

/** Keeps a backed-up member's roles and nickname current (no-op for members who aren't backed up). */
export async function trackMember(m: GuildMember | PartialGuildMember) {
  if (m.partial || m.user.bot) return;
  const cfg = await getGuildConfig(m.guild.id);
  if (!cfg.memberBackup.trackRoles) return;
  await getDb().update(memberBackups).set(snapshot(m)).where(and(eq(memberBackups.guildId, m.guild.id), eq(memberBackups.userId, m.id))).catch(() => undefined);
}

/** Refreshes roles/nicknames of every backed-up member still in the server. */
export async function syncBackupRoles(guild: Guild): Promise<number> {
  const rows = await getDb().select({ userId: memberBackups.userId }).from(memberBackups).where(eq(memberBackups.guildId, guild.id));
  if (!rows.length) return 0;
  await guild.members.fetch().catch(() => undefined);
  let n = 0;
  for (const r of rows) {
    const m = guild.members.cache.get(r.userId);
    if (!m) continue;
    await getDb().update(memberBackups).set(snapshot(m)).where(and(eq(memberBackups.guildId, guild.id), eq(memberBackups.userId, r.userId)));
    n++;
  }
  return n;
}

// ───────── Backup panel ─────────

/** Posts a "Back yourself up" panel: members press it, sign in with Discord, and they're saved. */
export async function postBackupPanel(guild: Guild, channelId: string) {
  const ch = await guild.channels.fetch(channelId).catch(() => null);
  if (!ch?.isTextBased() || !("send" in ch)) throw new Error("Pick a text channel.");
  const url = `${env.DASHBOARD_URL.replace(/\/$/, "")}/api/backup/start?guild=${guild.id}`;
  const msg = await ch.send({
    embeds: [brandEmbed("🛡️ Never lose this community", `If **${guild.name}** is ever raided, deleted or moves, we can bring you straight back — no hunting for invite links.\n\nPress the button, sign in with Discord and approve **Join servers for you**. That's it.\n\n-# MOTH only uses this to add you back to our server. You can withdraw any time in Discord → Settings → Authorized Apps.`, BRAND.info)],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel("Back me up").setEmoji("🛡️"))],
  });
  return { channelId: ch.id, messageId: msg.id };
}

/** For the dashboard: names of roles members had (for the "had role" filter). */
export async function knownRoleNames(sourceGuildId: string): Promise<{ name: string; count: number }[]> {
  const rows = await getDb().execute(sql`select r as name, count(*)::int as count from ${memberBackups}, jsonb_array_elements_text(${memberBackups.roleNames}) r where ${memberBackups.guildId} = ${sourceGuildId} and not ${memberBackups.revoked} group by r order by count(*) desc limit 60`);
  return (rows as unknown as { rows?: { name: string; count: number }[] }).rows ?? (rows as unknown as { name: string; count: number }[]);
}
