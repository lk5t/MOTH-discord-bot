import { AuditLogEvent, Client, Events, GatewayIntentBits, Options, Partials, type Guild } from "discord.js";
import { accentOf, installAccentEverywhere, primeTheme, runThemed } from "./lib/embeds.js";
import { recolourPanels } from "./modules/recolour.js";
import { EventSubscriber, closeDb, ensureGuild, getDb, guilds, invalidateGuildConfig, runMigrations, startHeartbeat, waitForDatabase, publishEvent, memberLevels } from "@moth/core";
import { eq, sql } from "drizzle-orm";
import { env } from "./env.js";
import { log, runtime } from "./context.js";
import { handleInteraction } from "./interactions.js";
import { scheduleGuildCommandSync, syncAllCommands, syncGuildCommands } from "./sync.js";
import { startInternalApi } from "./internal/api.js";
import { analytics } from "./modules/analytics.js";
import { checkMessage } from "./modules/automod.js";
import { onMemberJoin as securityJoin, relaxOldSecurityDefaults, trackDestructive, monitorRole } from "./modules/security.js";
import { onJoin, onLeave } from "./modules/welcome.js";
import { handleMessageXp } from "./modules/leveling.js";
import { fireAutomations, invalidateAutomations, startScheduledAutomations } from "./modules/automation.js";
import { invalidateCustomCommands, runTriggerCommands } from "./modules/customCommands.js";
import { onReaction } from "./modules/roleMenus.js";
import { handleAIMessage } from "./modules/ai.js";
import { trackTicketActivity } from "./modules/tickets.js";
import { assistOnMessage } from "./modules/ticketAssistant.js";
import { markInterruptedPulls, trackMember } from "./modules/memberBackup.js";
import { enforceAll, scheduleGate } from "./modules/verifyGate.js";
import { autoJoin, autoLogError, autoMemberUpdate, autoMessage, eventStarted, everyoneGuard, webhookGuard } from "./modules/auto.js";
import { checkGhostPing, smartAnswer } from "./modules/smart.js";
import { startScheduler, stopScheduler } from "./modules/scheduler.js";
import { addCurrency } from "./modules/economy.js";
import { getGuildConfig } from "@moth/core";
import * as serverLogs from "./modules/serverLogs.js";
import { loadTempVoice, onTempVoiceDeleted, onTempVoiceState } from "./modules/tempVoice.js";
import { handleSuggestionMessage } from "./modules/suggestions.js";
import { applyNickname, handleBump, handleCounting, loadScheduledPosts } from "./modules/botTools.js";
import { handleModmailDM, handleModmailStaff } from "./modules/modmail.js";
import { checkImpersonation, checkScam, crossServerCheck, refreshPhishingList } from "./modules/trust.js";
import { handleCoOwner } from "./modules/coowner.js";
import { dehoist, rememberRoles, restoreRoles, scheduleAutopilot, welcomeNewGuild } from "./modules/autopilot.js";
import { onStarboardReaction } from "./modules/starboard.js";
import { applyChannelRules, handleSticky, refreshStickies, updateStatsChannels } from "./modules/channelTools.js";

process.on("unhandledRejection", (err) => log.error({ err }, "unhandled rejection"));
process.on("uncaughtException", (err) => { log.fatal({ err }, "uncaught exception — exiting for supervisor restart"); process.exit(1); });

await waitForDatabase();
await runMigrations();
log.info("database ready");
await markInterruptedPulls().catch(() => undefined);

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration, GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMessageReactions, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.DirectMessages, GatewayIntentBits.GuildInvites,
    GatewayIntentBits.GuildWebhooks, GatewayIntentBits.GuildScheduledEvents,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.GuildMember, Partials.User],
  // Small caches keep memory low; anything missing is fetched on demand.
  makeCache: Options.cacheWithLimits({
    ...Options.DefaultMakeCacheSettings,
    MessageManager: 50, ThreadMemberManager: 0, PresenceManager: 0, GuildEmojiManager: 0, GuildStickerManager: 0,
    GuildScheduledEventManager: 0, StageInstanceManager: 0, AutoModerationRuleManager: 0, ReactionUserManager: 0, GuildBanManager: 0,
  }),
  sweepers: {
    ...Options.DefaultSweeperSettings,
    messages: { interval: 600, lifetime: 900 },
    threads: { interval: 3600, lifetime: 3600 },
    users: { interval: 3600, filter: () => (u) => u.bot && u.id !== u.client.user.id },
  },
  allowedMentions: { parse: ["users"] },
});
installAccentEverywhere(client);
runtime.client = client;

// Branding: every event handler runs with its server's accent colour + name, so all MOTH messages match the server.
const rawEmit = client.emit.bind(client);
client.emit = ((event: string, ...args: unknown[]) => {
  const a = args[0] as { guild?: Guild | null; message?: { guild?: Guild | null } } | undefined;
  const guild = a?.guild ?? a?.message?.guild ?? null;
  return runThemed(guild, () => rawEmit(event as never, ...(args as never[])));
}) as typeof client.emit;

const api = startInternalApi();
const stopHeartbeat = startHeartbeat("bot", () => ({ ready: runtime.ready, ping: client.ws.ping, guilds: client.guilds.cache.size, memoryMb: Math.round(process.memoryUsage().rss / 1048576), uptime: Math.round(process.uptime()) }));

const register = async (g: { id: string; name: string; icon: string | null; ownerId: string; memberCount: number }) =>
  ensureGuild({ id: g.id, name: g.name, icon: g.icon, ownerId: g.ownerId, memberCount: g.memberCount }).catch((err) => log.warn({ err, guild: g.id }, "guild registration failed"));

client.once(Events.ClientReady, async (c) => {
  log.info({ user: c.user.tag, guilds: c.guilds.cache.size }, "connected to Discord");
  for (const g of c.guilds.cache.values()) {
    await register(g);
    const me = g.members.me;
    if (me && !me.permissions.has("ViewAuditLog")) log.warn({guild:g.id},"Missing View Audit Log: anti-nuke attribution unavailable");
  }
  // Mark guilds MOTH was removed from while offline.
  const ids = [...c.guilds.cache.keys()];
  if (ids.length) await getDb().update(guilds).set({ active: false }).where(sql`${guilds.id} not in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`);
  await syncAllCommands(c);
  // Verification is required everywhere — set it up / re-lock anything that slipped.
  setTimeout(() => void enforceAll(c.guilds.cache.values()), 15_000).unref();
  // Repaint anything posted in an old colour so every panel matches the accent.
  setTimeout(() => void (async () => { for (const g of c.guilds.cache.values()) { await primeTheme(g.id); const a = accentOf(g.id); if (a !== undefined) await recolourPanels(g, undefined, a); } })(), 90_000).unref();
  await startScheduledAutomations(ids);
  analytics.start();
  startScheduler();
  await loadTempVoice().catch((err) => log.warn({ err }, "temp voice recovery failed"));
  await loadScheduledPosts().catch((err) => log.warn({ err }, "scheduled posts failed to load"));
  void refreshPhishingList();
  for (const g of c.guilds.cache.values()) { void applyNickname(g); void primeTheme(g.id); }
  for (const g of c.guilds.cache.values()) void serverLogs.cacheInvites(g);
  for (const g of c.guilds.cache.values()) void relaxOldSecurityDefaults(g.id).then((done) => done && log.info({ guild: g.id }, "moved to the lenient security defaults")).catch(() => undefined);
  runtime.ready = true;
  log.info("MOTH is ready");
});

client.on(Events.GuildCreate, async (g) => { await register(g); void serverLogs.cacheInvites(g); void welcomeNewGuild(g).catch(() => undefined); scheduleGate(g, "MOTH joined the server", 45_000); await syncGuildCommands(g); await startScheduledAutomations([g.id]); log.info({ guild: g.id, name: g.name }, "joined guild"); });
client.on(Events.GuildDelete, async (g) => { await getDb().update(guilds).set({ active: false, leftAt: new Date() }).where(eq(guilds.id, g.id)); log.info({ guild: g.id }, "left guild"); });
client.on(Events.GuildUpdate, (_o, g) => void register(g));
client.on(Events.InteractionCreate, (i) => void handleInteraction(i));

client.on(Events.MessageCreate, async (message) => {
  if (!message.inGuild()) {
    if (message.channel.isDMBased() && !message.author.bot) void handleModmailDM(message).catch((err) => log.warn({ err }, "modmail DM failed"));
    return;
  }
  try {
    analytics.message(message.guildId, message.channelId, message.author.id);
    void handleSticky(message);
    if (message.author.bot) {
      void handleBump(message).catch(() => undefined);
      // Bot messages can still trigger automations that opt in (e.g. bump reminders).
      void fireAutomations(message.guild, "message", { member: message.member, message, channel: message.channel });
      return;
    }
    if (await checkScam(message)) return; // scam link removed
    if (await checkMessage(message)) return; // removed by automod
    if (await autoMessage(message).catch(() => false)) return; // removed by an automation
    if (await handleSuggestionMessage(message)) return;
    if (await handleCounting(message)) return;
    if (await handleModmailStaff(message)) return;
    if (await handleCoOwner(message).catch((err) => { log.warn({ err }, "co-owner request failed"); return false; })) return;
    if (await applyChannelRules(message)) return;
    void trackTicketActivity(message);
    void assistOnMessage(message).catch((err) => log.warn({ err }, "ticket assistant failed"));
    void handleMessageXp(message);
    void (async () => { const cfg = await getGuildConfig(message.guildId); if (cfg.economy.enabled && cfg.economy.messageReward) await addCurrency(message.guildId, message.author.id, cfg.economy.messageReward); })().catch(() => undefined);
    void runTriggerCommands(message);
    void fireAutomations(message.guild, "message", { member: message.member, message, channel: message.channel });
    if (!(await smartAnswer(message).catch(() => false))) await handleAIMessage(message);
  } catch (err) { log.warn({ err }, "message handling failed"); }
});
client.on(Events.MessageUpdate, async (old, message) => {
  if (!message.inGuild() || message.partial || message.author.bot) return;
  serverLogs.logMessageEdit(old, message);
  await checkMessage(message).catch(() => undefined);
});
client.on(Events.MessageDelete, (message) => {
  serverLogs.logMessageDelete(message);
  void checkGhostPing(message).catch(() => undefined);
  // One of MOTH's panels may have been deleted — Autopilot re-posts it.
  if (message.inGuild() && message.author?.id === client.user?.id && message.components?.length) scheduleAutopilot(message.guild, "a MOTH panel was deleted", 30_000);
  if (message.inGuild() && !message.author?.bot) void fireAutomations(message.guild, "message_delete", { member: message.member, user: message.author, channel: message.channel, text: message.content ?? "" });
});
client.on(Events.MessageBulkDelete, (messages, channel) => serverLogs.logBulkDelete(messages, channel));
client.on(Events.ThreadCreate, async (thread, newly) => {
  if (!newly) return;
  const owner = thread.ownerId ? await thread.guild.members.fetch(thread.ownerId).catch(() => null) : null;
  if (owner?.user.bot) return;
  const starter = await thread.fetchStarterMessage().catch(() => null);
  void fireAutomations(thread.guild, "thread_create", { member: owner, user: owner?.user, channel: thread, parentId: thread.parentId, text: starter?.content ?? thread.name });
});

client.on(Events.GuildMemberAdd, async (member) => {
  analytics.join(member.guild.id);
  await securityJoin(member).catch((err) => log.warn({ err }, "security join check failed"));
  if (!member.guild.members.cache.has(member.id)) return; // removed by raid protection
  const invite = await serverLogs.resolveJoinInvite(member).catch(() => null);
  void crossServerCheck(member).catch(() => undefined);
  void checkImpersonation(member).catch(() => undefined);
  void autoJoin(member).catch(autoLogError);
  serverLogs.logMemberJoin(member, invite);
  await onJoin(member).catch((err) => log.warn({ err }, "welcome failed"));
  await restoreRoles(member).catch(() => undefined);
  void dehoist(member);
  void fireAutomations(member.guild, "member_join", { member, user: member.user, invite });
  void publishEvent("member.joined", member.guild.id, { userId: member.id, memberCount: member.guild.memberCount });
});
client.on(Events.GuildMemberRemove, async (member) => {
  analytics.leave(member.guild.id);
  await onLeave(member).catch(() => undefined);
  void rememberRoles(member);
  serverLogs.logMemberLeave(member);
  void serverLogs.markInviteLeft(member.guild.id, member.id);
  void fireAutomations(member.guild, "member_leave", { user: member.user });
  void publishEvent("member.left", member.guild.id, { userId: member.id, memberCount: member.guild.memberCount });
});
client.on(Events.GuildMemberUpdate, (oldM, newM) => {
  serverLogs.logMemberUpdate(oldM, newM);
  void autoMemberUpdate(oldM, newM).catch(autoLogError);
  if (oldM.partial || oldM.nickname !== newM.nickname || !oldM.roles.cache.equals(newM.roles.cache)) void trackMember(newM);
  if (oldM.displayName !== newM.displayName) { void dehoist(newM); void checkImpersonation(newM).catch(() => undefined); }
  if (oldM.partial) return;
  for (const r of newM.roles.cache.keys()) if (!oldM.roles.cache.has(r)) void fireAutomations(newM.guild, "role_added", { member: newM, roleId: r });
  for (const r of oldM.roles.cache.keys()) if (!newM.roles.cache.has(r)) void fireAutomations(newM.guild, "role_removed", { member: newM, roleId: r });
  if (!oldM.premiumSince && newM.premiumSince) void fireAutomations(newM.guild, "boost", { member: newM });
});
client.on(Events.MessageReactionAdd, async (reaction, user) => {
  await onReaction(reaction, user, true).catch(() => undefined);
  onStarboardReaction(reaction, user);
  const guild = reaction.message.guild;
  if (guild && !user.bot) {
    const member = await guild.members.fetch(user.id).catch(() => null);
    const msg = reaction.message.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
    void fireAutomations(guild, "reaction_add", { member, user: member?.user, emoji: reaction.emoji.id ? `<:${reaction.emoji.name}:${reaction.emoji.id}>` : reaction.emoji.name ?? "", message: msg?.inGuild() ? msg : null, channel: reaction.message.channel as never });
  }
});
client.on(Events.MessageReactionRemove, (reaction, user) => { void onReaction(reaction, user, false).catch(() => undefined); onStarboardReaction(reaction, user); });

// Voice tracking: XP + analytics minutes, and voice triggers.
const voiceSessions = new Map<string, number>();
client.on(Events.VoiceStateUpdate, async (oldS, newS) => {
  const key = `${newS.guild.id}:${newS.id}`;
  serverLogs.logVoice(oldS, newS);
  void onTempVoiceState(oldS, newS).catch((err) => log.warn({ err }, "temp voice failed"));
  if (!oldS.channelId && newS.channelId) { voiceSessions.set(key, Date.now()); void fireAutomations(newS.guild, "voice_join", { member: newS.member, channel: newS.channel }); }
  if (oldS.channelId && !newS.channelId) {
    void fireAutomations(newS.guild, "voice_leave", { member: oldS.member, channel: oldS.channel });
    const started = voiceSessions.get(key); voiceSessions.delete(key);
    if (!started || !oldS.member || oldS.member.user.bot) return;
    const minutes = Math.floor((Date.now() - started) / 60_000);
    if (minutes < 1) return;
    analytics.voice(newS.guild.id, minutes);
    await getDb().insert(memberLevels).values({ guildId: newS.guild.id, userId: newS.id, voiceMinutes: minutes }).onConflictDoUpdate({ target: [memberLevels.guildId, memberLevels.userId], set: { voiceMinutes: sql`${memberLevels.voiceMinutes} + ${minutes}` } }).catch(() => undefined);
    const cfg = await getGuildConfig(newS.guild.id);
    if (cfg.leveling.enabled && cfg.leveling.voiceXpPerMinute) {
      const { addXp } = await import("./modules/leveling.js");
      await addXp(oldS.member, Math.min(minutes, 240) * cfg.leveling.voiceXpPerMinute, null).catch(() => undefined);
    }
  }
});

// Anti-nuke monitoring.
client.on(Events.ChannelDelete, (ch) => {
  void onTempVoiceDeleted(ch.id);
  serverLogs.logChannel(ch, "deleted");
  if ("guild" in ch && ch.guild) scheduleAutopilot(ch.guild, `#${"name" in ch ? ch.name : "channel"} was deleted`);
});
client.on(Events.GuildAuditLogEntryCreate, (entry, guild) => {
  const kind = entry.action === AuditLogEvent.ChannelDelete ? "channel"
    : entry.action === AuditLogEvent.RoleDelete ? "role"
    : entry.action === AuditLogEvent.MemberBanAdd ? "ban" : null;
  if (kind && entry.executorId) void trackDestructive(guild, kind, entry.executorId, entry.id, entry.createdTimestamp).catch(autoLogError);
});
client.on(Events.GuildRoleDelete, role => serverLogs.logRole(role, "deleted"));
client.on(Events.GuildBanAdd, ban => serverLogs.logBan(ban, true));
client.on(Events.GuildBanRemove, (ban) => serverLogs.logBan(ban, false));
client.on(Events.ChannelCreate, (ch) => {
  serverLogs.logChannel(ch, "created");
  if ("guild" in ch && ch.guild) { scheduleGate(ch.guild, `#${ch.name} was created`); scheduleAutopilot(ch.guild, `#${ch.name} was created`); }
});
client.on(Events.ChannelUpdate, (a, b) => {
  serverLogs.logChannelUpdate(a, b);
  // Someone opened a channel up to @everyone — lock it again.
  if ("guild" in b && b.guild && "permissionOverwrites" in b && "permissionOverwrites" in a) {
    const was = a.permissionOverwrites.cache.get(b.guild.id), now = b.permissionOverwrites.cache.get(b.guild.id);
    if (!!was?.deny.has("ViewChannel") !== !!now?.deny.has("ViewChannel") || a.parentId !== b.parentId) scheduleGate(b.guild, `#${b.name} permissions changed`);
  }
});
client.on(Events.ChannelDelete, (ch) => { if ("guild" in ch && ch.guild) scheduleGate(ch.guild, "a channel was deleted", 5000); });
client.on(Events.GuildRoleDelete, (role) => scheduleGate(role.guild, `role ${role.name} was deleted`, 5000));
client.on(Events.GuildRoleCreate, (role) => serverLogs.logRole(role, "created"));
client.on(Events.GuildRoleUpdate, (a, b) => { serverLogs.logRoleUpdate(a, b); void monitorRole(a,b).catch(autoLogError); void everyoneGuard(a, b).catch(autoLogError); });
client.on(Events.WebhooksUpdate, (ch) => void webhookGuard(ch as never).catch(autoLogError));
client.on(Events.GuildScheduledEventUpdate, (a, b) => void eventStarted(a, b).catch(autoLogError));
client.on(Events.InviteCreate, (inv) => serverLogs.onInviteCreate(inv));
client.on(Events.InviteDelete, (inv) => serverLogs.onInviteDelete(inv));

client.on(Events.ShardDisconnect, (_e, id) => log.warn({ shard: id }, "gateway disconnected"));
client.on(Events.ShardReconnecting, (id) => log.info({ shard: id }, "gateway reconnecting"));
client.on(Events.ShardResume, (id) => log.info({ shard: id }, "gateway resumed"));
client.on(Events.Error, (err) => log.error({ err }, "client error"));
client.on(Events.Warn, (m) => log.warn(m));

// Dashboard → bot synchronisation.
const events = new EventSubscriber(env.DATABASE_URL, (m) => log.warn(m));
events.on((e) => {
  if (e.type === "config.updated") {
    invalidateGuildConfig(e.guildId);
    void primeTheme(e.guildId).then(({ before, after }) => {
      const g = client.guilds.cache.get(e.guildId);
      if (g && before !== undefined && before !== after) void recolourPanels(g, before, after);
    });
    const g = client.guilds.cache.get(e.guildId);
    if (g) setTimeout(() => { void refreshStickies(g).catch(() => undefined); void updateStatsChannels(g).catch(() => undefined); void applyNickname(g); }, 1500);
  }
  if (e.type === "automations.updated") invalidateAutomations(e.guildId);
  if (e.type === "posts.updated") void loadScheduledPosts(e.guildId);
  if (e.type === "commands.updated") {
    invalidateCustomCommands(e.guildId);
    const g = client.guilds.cache.get(e.guildId);
    if (g) scheduleGuildCommandSync(g);
  }
});
await events.start();

async function shutdown(signal: string) {
  log.info({ signal }, "shutting down");
  runtime.ready = false;
  stopScheduler(); stopHeartbeat();
  await analytics.stop().catch(() => undefined);
  await events.stop();
  api.close();
  await client.destroy();
  await closeDb();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

await client.login(env.DISCORD_TOKEN);
