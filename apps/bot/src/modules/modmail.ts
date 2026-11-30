import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, StringSelectMenuBuilder,
  type Guild, type Interaction, type Message, type TextChannel, type ThreadChannel,
} from "discord.js";
import { and, eq } from "drizzle-orm";
import { getDb, getGuildConfig, modmailThreads, truncate } from "@moth/core";
import { cid } from "../commands/types.js";
import { accentColor, brandEmbed, BRAND } from "../lib/embeds.js";
import { log, runtime } from "../context.js";

/**
 * Modmail: members DM MOTH, staff answer in a private thread. Messages in the
 * thread starting with "#" are internal notes and are not sent to the member.
 */

type Row = typeof modmailThreads.$inferSelect;
const pending = new Map<string, Message>(); // userId → DM waiting for a server choice

const attachmentsOf = (m: Message) => [...m.attachments.values()].map((a) => a.url).join("\n");

async function eligibleGuilds(userId: string): Promise<Guild[]> {
  const out: Guild[] = [];
  for (const g of runtime.client?.guilds.cache.values() ?? []) {
    const cfg = await getGuildConfig(g.id).catch(() => null);
    if (!cfg?.modmail.enabled || !cfg.modmail.channelId || !g.channels.cache.has(cfg.modmail.channelId)) continue;
    if (g.members.cache.has(userId) || await g.members.fetch(userId).then(() => true).catch(() => false)) out.push(g);
  }
  return out;
}

async function openThread(guild: Guild, msg: Message): Promise<Row | null> {
  const cfg = (await getGuildConfig(guild.id)).modmail;
  const parent = guild.channels.cache.get(cfg.channelId!) as TextChannel | undefined;
  if (!parent || parent.type !== ChannelType.GuildText) return null;
  const member = await guild.members.fetch(msg.author.id).catch(() => null);
  const thread = await parent.threads.create({ name: truncate(`📨 ${msg.author.username}`, 100), autoArchiveDuration: 10080, reason: "Modmail" });
  const [row] = await getDb().insert(modmailThreads).values({ guildId: guild.id, userId: msg.author.id, threadId: thread.id }).returning();
  const head = brandEmbed(`📨 Modmail from ${msg.author.username}`, `<@${msg.author.id}> \`${msg.author.id}\`\nAccount created <t:${Math.floor(msg.author.createdTimestamp / 1000)}:R>${member?.joinedTimestamp ? ` · joined <t:${Math.floor(member.joinedTimestamp / 1000)}:R>` : ""}\n${member ? `Roles: ${member.roles.cache.filter((r) => r.id !== guild.id).map((r) => `<@&${r.id}>`).join(" ") || "none"}` : ""}\n\nReply in this thread to answer. Start a message with **#** for a staff-only note.`).setThumbnail(msg.author.displayAvatarURL());
  await thread.send({
    content: cfg.pingRoleIds.map((r) => `<@&${r}>`).join(" ") || undefined, embeds: [head],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(cid("modmail", "close", thread.id)).setLabel("Close").setEmoji("🔒").setStyle(ButtonStyle.Secondary))],
    allowedMentions: { roles: cfg.pingRoleIds },
  });
  await msg.author.send({ embeds: [brandEmbed(`📨 ${guild.name} staff`, cfg.greeting, BRAND.info)] }).catch(() => undefined);
  return row;
}

async function relayToThread(row: Row, msg: Message) {
  const guild = runtime.client?.guilds.cache.get(row.guildId);
  const thread = guild?.channels.cache.get(row.threadId) as ThreadChannel | undefined ?? await guild?.channels.fetch(row.threadId).catch(() => null) as ThreadChannel | null;
  if (!thread) { await getDb().update(modmailThreads).set({ status: "closed", closedAt: new Date() }).where(eq(modmailThreads.id, row.id)); return false; }
  if (thread.archived) await thread.setArchived(false).catch(() => undefined);
  const files = attachmentsOf(msg);
  await thread.send({ embeds: [new EmbedBuilder().setColor(BRAND.info).setAuthor({ name: msg.author.username, iconURL: msg.author.displayAvatarURL() }).setDescription(truncate(msg.content || "*(no text)*", 4000)).setTimestamp()], content: files || undefined, allowedMentions: { parse: [] } });
  await getDb().update(modmailThreads).set({ messages: row.messages + 1 }).where(eq(modmailThreads.id, row.id));
  await msg.react("✅").catch(() => undefined);
  return true;
}

/** A DM to MOTH. */
export async function handleModmailDM(msg: Message) {
  if (msg.author.bot) return;
  const [row] = await getDb().select().from(modmailThreads).where(and(eq(modmailThreads.userId, msg.author.id), eq(modmailThreads.status, "open")));
  if (row && await relayToThread(row, msg)) return;
  const guilds = await eligibleGuilds(msg.author.id);
  if (!guilds.length) return void msg.reply("Hi! None of the servers we share have modmail turned on, so I can't pass this on.").catch(() => undefined);
  if (guilds.length === 1) {
    const r = await openThread(guilds[0], msg).catch((err) => { log.warn({ err }, "modmail open failed"); return null; });
    if (r) await relayToThread(r, msg);
    return;
  }
  pending.set(msg.author.id, msg);
  await msg.reply({
    content: "Which server's staff do you want to contact?",
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId(cid("modmail", "pick")).setPlaceholder("Choose a server").addOptions(guilds.slice(0, 25).map((g) => ({ label: truncate(g.name, 100), value: g.id }))))],
  }).catch(() => undefined);
}

/** Staff message inside a modmail thread → DM the member. */
export async function handleModmailStaff(msg: Message<true>): Promise<boolean> {
  if (!msg.channel.isThread() || msg.author.bot) return false;
  const [row] = await getDb().select().from(modmailThreads).where(and(eq(modmailThreads.threadId, msg.channelId), eq(modmailThreads.status, "open")));
  if (!row) return false;
  if (msg.content.startsWith("#")) return true; // internal note
  const cfg = (await getGuildConfig(msg.guildId)).modmail;
  const user = await msg.client.users.fetch(row.userId).catch(() => null);
  const files = attachmentsOf(msg);
  const sent = await user?.send({
    embeds: [new EmbedBuilder().setColor(accentColor()).setAuthor({ name: cfg.anonymousStaff ? `${msg.guild.name} staff` : `${msg.member?.displayName ?? msg.author.username} · ${msg.guild.name}`, iconURL: cfg.anonymousStaff ? msg.guild.iconURL() ?? undefined : msg.author.displayAvatarURL() }).setDescription(truncate(msg.content || "*(attachment)*", 4000)).setTimestamp()],
    content: files || undefined,
  }).then(() => true).catch(() => false);
  await msg.react(sent ? "✅" : "❌").catch(() => undefined);
  if (!sent) await msg.reply("Couldn't DM them — they may have DMs closed or left the server.").catch(() => undefined);
  return true;
}

export async function closeModmail(threadId: string, closerName: string) {
  const [row] = await getDb().select().from(modmailThreads).where(and(eq(modmailThreads.threadId, threadId), eq(modmailThreads.status, "open")));
  if (!row) return false;
  await getDb().update(modmailThreads).set({ status: "closed", closedAt: new Date() }).where(eq(modmailThreads.id, row.id));
  const guild = runtime.client?.guilds.cache.get(row.guildId);
  const user = await runtime.client?.users.fetch(row.userId).catch(() => null);
  await user?.send({ embeds: [brandEmbed("🔒 Conversation closed", `Your conversation with **${guild?.name ?? "the server"}** staff was closed. Message me again any time to open a new one.`, BRAND.info)] }).catch(() => undefined);
  const thread = guild?.channels.cache.get(threadId) as ThreadChannel | undefined;
  await thread?.send({ embeds: [brandEmbed(undefined, `🔒 Closed by ${closerName}.`, BRAND.info)] }).catch(() => undefined);
  await thread?.setLocked(true).catch(() => undefined);
  await thread?.setArchived(true).catch(() => undefined);
  return true;
}

/** Handles modmail buttons/menus — also in DMs, where other components aren't allowed. Returns true if handled. */
export async function handleModmailInteraction(i: Interaction): Promise<boolean> {
  if (!i.isMessageComponent() || !i.customId.startsWith("moth:modmail:")) return false;
  const [, , action, arg] = i.customId.split(":");
  if (action === "pick" && i.isStringSelectMenu()) {
    const msg = pending.get(i.user.id); pending.delete(i.user.id);
    const guild = runtime.client?.guilds.cache.get(i.values[0]);
    if (!msg || !guild) { await i.update({ content: "That request expired — send your message again.", components: [] }); return true; }
    await i.update({ content: `Sending to **${guild.name}** staff…`, components: [] });
    const row = await openThread(guild, msg).catch(() => null);
    if (row) await relayToThread(row, msg);
    return true;
  }
  if (action === "close" && i.inCachedGuild()) {
    const cfg = (await getGuildConfig(i.guildId)).modmail;
    const staff = i.member.permissions.has("ManageMessages") || i.member.roles.cache.some((r) => cfg.staffRoleIds.includes(r.id));
    if (!staff) { await i.reply({ content: "Only staff can close modmail.", ephemeral: true }); return true; }
    await i.deferUpdate();
    await closeModmail(arg, i.user.username);
    return true;
  }
  return false;
}
