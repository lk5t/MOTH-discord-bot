import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits,
  type Guild, type Message, type TextChannel,
} from "discord.js";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  getDb, getGuildConfig, knowledge, tickets, resolveAIClient, recordAIUsage, relevantKnowledge, ticketAssistantPrompt,
  STAFF_TOKEN, LEARN_PROMPT, parseLearned, type ChatMessage, type TicketCategoryDef,
} from "@moth/core";
import { brandEmbed, BRAND } from "../lib/embeds.js";
import { cid, type ComponentHandler } from "../commands/types.js";
import { respond } from "../lib/util.js";
import { log } from "../context.js";

type Ticket = typeof tickets.$inferSelect;
const AI_TITLE = "🤖 Support assistant";

// ───────────────────────── Server knowledge ─────────────────────────

const INFO_NAME = /(rules|faq|info|about|guide|how-?to|pricing|prices|store|shop|server-?ip|start-?here|read-?me|announce|links|payment|refund|tos|terms)/i;
const infoCache = new Map<string, { at: number; text: string }>();

/** Recent text from the server's public info channels (rules, FAQ, store…), cached 15 min. */
export async function infoChannelText(guild: Guild): Promise<string> {
  const hit = infoCache.get(guild.id);
  if (hit && Date.now() - hit.at < 15 * 60_000) return hit.text;
  const chans = guild.channels.cache.filter((c) => c.type === ChannelType.GuildText && INFO_NAME.test(c.name) && !/ticket/i.test(c.name)).first(8) as TextChannel[];
  const parts: string[] = [];
  for (const c of chans) {
    if (!c.permissionsFor(guild.members.me!)?.has(PermissionFlagsBits.ReadMessageHistory)) continue;
    if (!memberCanSee(c) || /staff|mod|admin|log/i.test(c.name)) continue;
    const msgs = await c.messages.fetch({ limit: 5 }).catch(() => null);
    const text = [...(msgs?.values() ?? [])].reverse().map((m) => [m.content, ...m.embeds.map((e) => [e.title, e.description, ...e.fields.map((f) => `${f.name}: ${f.value}`)].filter(Boolean).join("\n"))].filter(Boolean).join("\n")).join("\n").trim();
    if (text) parts.push(`#${c.name}${c.topic ? ` (${c.topic.slice(0, 100)})` : ""}:\n${text.slice(0, 700)}`);
  }
  const text = parts.join("\n\n").slice(0, 3000);
  infoCache.set(guild.id, { at: Date.now(), text });
  return text;
}

/** Everyone (or an ordinary, non-staff role such as Verified) can read it — never leak staff-only channels. */
function memberCanSee(c: TextChannel): boolean {
  const everyone = c.guild.roles.everyone;
  if (c.permissionsFor(everyone)?.has(PermissionFlagsBits.ViewChannel)) return true;
  const staffish = PermissionFlagsBits.ManageMessages | PermissionFlagsBits.KickMembers | PermissionFlagsBits.BanMembers | PermissionFlagsBits.ModerateMembers | PermissionFlagsBits.Administrator | PermissionFlagsBits.ManageGuild;
  return c.permissionOverwrites.cache.some((o) => {
    if (!o.allow.has(PermissionFlagsBits.ViewChannel)) return false;
    const role = c.guild.roles.cache.get(o.id);
    return !!role && !role.managed && (role.permissions.bitfield & staffish) === 0n && !/staff|mod|admin|support|team|owner/i.test(role.name);
  });
}

export async function guildKnowledge(guildId: string) {
  return getDb().select({ id: knowledge.id, question: knowledge.question, answer: knowledge.answer }).from(knowledge).where(eq(knowledge.guildId, guildId)).orderBy(desc(knowledge.uses)).limit(500);
}

export async function markUsed(ids: number[]) {
  if (ids.length) await getDb().update(knowledge).set({ uses: sql`${knowledge.uses} + 1` }).where(sql`${knowledge.id} in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`).catch(() => undefined);
}

// ───────────────────────── Ticket assistant ─────────────────────────

const pending = new Map<string, NodeJS.Timeout>();
const busy = new Set<string>();

function controls(ticketId: string) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(cid("tai", "solved", ticketId)).setLabel("That fixed it").setEmoji("✅").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(cid("tai", "human", ticketId)).setLabel("I need a human").setEmoji("🙋").setStyle(ButtonStyle.Secondary),
  );
}

/** Called when a ticket opens: the assistant gets going straight away. */
export async function assistOnOpen(channel: TextChannel, t: Ticket, cat: TicketCategoryDef, answers: { question: string; answer: string }[]): Promise<void> {
  const cfg = await getGuildConfig(channel.guildId);
  if (!cfg.tickets.aiAssist && !cfg.tickets.aiFirstResponse) return;
  if (!(await resolveAIClient(channel.guildId, cfg.ai.providerId))) return;
  if (answers.some((a) => a.answer.trim().length > 3)) return void reply(channel, t.id, cat.label);
  await channel.send({
    embeds: [brandEmbed(AI_TITLE, `Hi <@${t.openerId}>! Staff have been notified. While you wait, tell me what's going on — I'll try to sort it out right away.`, BRAND.info).setFooter({ text: "AI assistant · steps aside as soon as staff reply" })],
    allowedMentions: { parse: [] },
  });
}

/** A member wrote in their ticket: answer if staff haven't arrived yet. Waits for them to finish typing. */
export async function assistOnMessage(message: Message<true>): Promise<void> {
  if (message.author.bot) return;
  const [t] = await getDb().select().from(tickets).where(eq(tickets.channelId, message.channelId)).orderBy(desc(tickets.createdAt)).limit(1);
  if (!t || t.status !== "open" || t.aiState !== "active") return;
  if (message.author.id !== t.openerId) {
    // Staff are here — the assistant steps aside for good.
    if (t.firstResponseAt == null) { clearTimeout(pending.get(message.channelId)); pending.delete(message.channelId); }
    return;
  }
  if (t.firstResponseAt) return;
  const cfg = await getGuildConfig(message.guildId);
  if (!cfg.tickets.aiAssist) return;
  clearTimeout(pending.get(message.channelId));
  pending.set(message.channelId, setTimeout(() => {
    pending.delete(message.channelId);
    void reply(message.channel as TextChannel, t.id, t.categoryLabel ?? "Support").catch((err) => log.warn({ err }, "ticket assistant failed"));
  }, 4500));
}

async function reply(channel: TextChannel, ticketId: string, category: string): Promise<void> {
  if (busy.has(channel.id)) return;
  busy.add(channel.id);
  try {
    const db = getDb();
    const [t] = await db.select().from(tickets).where(eq(tickets.id, ticketId));
    if (!t || t.status !== "open" || t.aiState !== "active" || t.firstResponseAt) return;
    const cfg = await getGuildConfig(channel.guildId);
    const ai = await resolveAIClient(channel.guildId, cfg.ai.providerId);
    if (!ai) return;
    if (t.aiReplies >= cfg.tickets.aiMaxReplies) return handoff(channel, t, "I've done what I can here");

    // The conversation so far, oldest first.
    const msgs = [...(await channel.messages.fetch({ limit: 30 })).values()].reverse();
    const me = channel.client.user.id;
    const convo: ChatMessage[] = [];
    if (t.answers?.length) convo.push({ role: "user", content: t.answers.map((a) => `${a.question}: ${a.answer}`).join("\n") });
    for (const m of msgs) {
      if (m.author.id === t.openerId && m.content.trim()) convo.push({ role: "user", content: m.content.slice(0, 1500) + (m.attachments.size ? `\n[attached ${m.attachments.size} file(s)]` : "") });
      else if (m.author.id === me && m.embeds[0]?.title === AI_TITLE && m.embeds[0].description) convo.push({ role: "assistant", content: m.embeds[0].description });
    }
    if (!convo.length || convo[convo.length - 1].role !== "user") return;
    const query = convo.filter((c) => c.role === "user").map((c) => c.content).join("\n").slice(-1500);
    const learned = relevantKnowledge(query, await guildKnowledge(channel.guildId), 5);
    const system = ticketAssistantPrompt({
      server: channel.guild.name, assistant: cfg.ai.personality.name || "MOTH", category,
      knowledge: cfg.tickets.aiKnowledge, info: await infoChannelText(channel.guild), learned,
    });
    await channel.sendTyping().catch(() => undefined);
    const r = await ai.complete([{ role: "system", content: system }, ...mergeTurns(convo).slice(-12)], { maxTokens: 400, signal: AbortSignal.timeout(90_000) });
    await recordAIUsage({ guildId: channel.guildId, userId: t.openerId, feature: "ticket_assistant", inputTokens: r.inputTokens, outputTokens: r.outputTokens, providerKind: ai.config.kind });
    void markUsed(learned.map((l) => l.id));

    // Staff may have turned up while we were thinking.
    const [now] = await db.select().from(tickets).where(eq(tickets.id, t.id));
    if (!now || now.firstResponseAt || now.aiState !== "active" || now.status !== "open") return;
    const wantsStaff = r.text.includes(STAFF_TOKEN);
    const text = r.text.replaceAll(STAFF_TOKEN, "").trim();
    await db.update(tickets).set({ aiReplies: sql`${tickets.aiReplies} + 1` }).where(eq(tickets.id, t.id));
    if (text) await channel.send({
      embeds: [brandEmbed(AI_TITLE, text.slice(0, 4000), BRAND.info).setFooter({ text: wantsStaff ? "AI assistant · passing this to staff" : "AI assistant · staff can see this and will follow up if needed" })],
      components: wantsStaff ? [] : [controls(t.id)], allowedMentions: { parse: [] },
    });
    if (wantsStaff) await handoff(channel, now, "this needs a staff member");
  } finally { busy.delete(channel.id); }
}

/** Merges consecutive same-role turns (some providers reject them). */
function mergeTurns(c: ChatMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const m of c) { const last = out[out.length - 1]; if (last?.role === m.role) last.content += `\n${m.content}`; else out.push({ ...m }); }
  return out;
}

/** The assistant stops and leaves staff a short brief. */
async function handoff(channel: TextChannel, t: Ticket, why: string): Promise<void> {
  await getDb().update(tickets).set({ aiState: "handoff" }).where(eq(tickets.id, t.id));
  const brief = await briefFor(channel, t).catch(() => null);
  await channel.send({ embeds: [brandEmbed("🙋 Over to staff", `${why[0].toUpperCase()}${why.slice(1)} — a staff member will take it from here.${brief ? `\n\n**Brief for staff**\n${brief}` : ""}`, BRAND.warning)], allowedMentions: { parse: [] } });
}

async function briefFor(channel: TextChannel, t: Ticket): Promise<string | null> {
  const cfg = await getGuildConfig(channel.guildId);
  const ai = await resolveAIClient(channel.guildId, cfg.ai.providerId);
  if (!ai) return null;
  const msgs = [...(await channel.messages.fetch({ limit: 30 })).values()].reverse().filter((m) => m.author.id === t.openerId && m.content).map((m) => m.content.slice(0, 600));
  if (!msgs.length && !t.answers?.length) return null;
  const r = await ai.complete([
    { role: "system", content: "Start with one suggested category (account, technical, moderation, billing, or general). Then summarise this request in at most 3 short bullet points: the problem, key details given (IDs, versions, what they tried), and what they want. No preamble." },
    { role: "user", content: [...(t.answers ?? []).map((a) => `${a.question}: ${a.answer}`), ...msgs].join("\n").slice(-4000) },
  ], { maxTokens: 200, signal: AbortSignal.timeout(60_000) });
  return r.text.trim().slice(0, 900) || null;
}

/** On close: if staff solved it, remember the answer for next time. */
export async function learnFromTicket(guild: Guild, t: Ticket, messages: Message[]): Promise<void> {
  const cfg = await getGuildConfig(guild.id);
  if (!cfg.tickets.aiLearn) return;
  const staffSaid = messages.filter((m) => !m.author.bot && m.author.id !== t.openerId && m.content.trim().length > 15);
  if (!staffSaid.length) return;
  const ai = await resolveAIClient(guild.id, cfg.ai.providerId);
  if (!ai) return;
  const transcript = messages.filter((m) => !m.author.bot && m.content.trim()).map((m) => `${m.author.id === t.openerId ? "Member" : "Staff"}: ${m.content.slice(0, 600)}`).join("\n").slice(-6000);
  const r = await ai.complete([{ role: "system", content: LEARN_PROMPT }, { role: "user", content: `Ticket category: ${t.categoryLabel}\n${(t.answers ?? []).map((a) => `${a.question}: ${a.answer}`).join("\n")}\n\n${transcript}` }], { maxTokens: 300, json: true, signal: AbortSignal.timeout(90_000) });
  await recordAIUsage({ guildId: guild.id, feature: "ticket_learn", inputTokens: r.inputTokens, outputTokens: r.outputTokens, providerKind: ai.config.kind });
  const entry = parseLearned(r.text);
  if (!entry) return;
  // Skip near-duplicates of what we already know.
  const known = await guildKnowledge(guild.id);
  if (relevantKnowledge(entry.question, known, 1, 0.8).length) return;
  await getDb().insert(knowledge).values({ guildId: guild.id, question: entry.question, answer: entry.answer, source: "ticket", ticketNumber: t.number });
  log.info({ guild: guild.id, ticket: t.number }, "learned an answer from a ticket");
}

export const ticketAssistantComponents: ComponentHandler = {
  prefix: "tai",
  async handle(i, [action, id]) {
    const [t] = await getDb().select().from(tickets).where(and(eq(tickets.id, id), eq(tickets.guildId, i.guildId)));
    if (!t || t.status !== "open") return respond(i, { content: "This ticket is already closed.", ephemeral: true });
    if (i.user.id !== t.openerId) return respond(i, { content: "Only the person who opened the ticket can use these.", ephemeral: true });
    if (action === "solved") {
      await i.deferUpdate();
      await i.message?.edit({ components: [] }).catch(() => undefined);
      const { closeTicket } = await import("./tickets.js");
      await closeTicket(i.member, t.id, "Solved by the support assistant");
      return;
    }
    if (action === "human") {
      await i.deferUpdate();
      await i.message?.edit({ components: [] }).catch(() => undefined);
      await handoff(i.channel as TextChannel, t, `<@${t.openerId}> asked for a human`);
    }
  },
};
