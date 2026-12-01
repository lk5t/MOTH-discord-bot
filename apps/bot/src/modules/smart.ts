import { ChannelType, type GuildMember, type Message, type PartialMessage, type TextBasedChannel } from "discord.js";
import { AuditLogEvent } from "discord.js";
import { getGuildConfig, looksLikeQuestion, recordAIUsage, relevantKnowledge, resolveAIClient, type ChatMessage } from "@moth/core";
import { brandEmbed, BRAND } from "../lib/embeds.js";
import { executor } from "./serverLogs.js";
import { guildKnowledge, markUsed } from "./ticketAssistant.js";
import { log } from "../context.js";

// ───────── Ghost pings ─────────

/** Someone pinged and deleted it straight away — say who, so nobody's left wondering. */
export async function checkGhostPing(m: Message | PartialMessage): Promise<void> {
  if (!m.inGuild() || m.partial || m.author.bot || !m.content) return;
  if (Date.now() - m.createdTimestamp > 3 * 60_000) return;
  const users = [...m.mentions.users.values()].filter((u) => !u.bot && u.id !== m.author.id);
  const roles = [...m.mentions.roles.values()];
  if (!users.length && !roles.length && !m.mentions.everyone) return;
  const cfg = await getGuildConfig(m.guildId);
  if (!cfg.smart.ghostPings) return;
  // Removed by a moderator or auto-mod? Then it isn't a ghost ping.
  await new Promise((r) => setTimeout(r, 1500));
  if (await executor(m.guild, AuditLogEvent.MessageDelete, m.author.id)) return;
  const who = [...users.map((u) => `<@${u.id}>`), ...roles.map((r) => `<@&${r.id}>`), ...(m.mentions.everyone ? ["@everyone"] : [])].slice(0, 10).join(", ");
  const text = m.content.replace(/```/g, "ʼʼʼ").slice(0, 300);
  if (!("send" in m.channel)) return;
  await m.channel.send({
    embeds: [brandEmbed("👻 Ghost ping", `<@${m.author.id}> pinged ${who} and deleted it.\n> ${text.replace(/\n/g, "\n> ")}`, BRAND.warning).setFooter({ text: "MOTH spots pings that vanish" })],
    allowedMentions: { parse: [] },
  }).catch(() => undefined);
}

// ───────── Smart answers in help channels ─────────

const HELP_NAME = /(help|support|question|ask|faq|troubleshoot)/i;
const answered = new Map<string, number>(); // channel → last answer time

/** In help channels, answer a question straight away when MOTH already knows the answer. */
export async function smartAnswer(message: Message<true>): Promise<boolean> {
  if (message.author.bot || !message.member || message.channel.type !== ChannelType.GuildText && !message.channel.isThread()) return false;
  if (!looksLikeQuestion(message.content)) return false;
  const cfg = await getGuildConfig(message.guildId);
  if (!cfg.smart.answers) return false;
  const chan = message.channel.isThread() ? message.channel.parent : message.channel;
  if (!chan) return false;
  const inHelp = cfg.smart.answerChannelIds.length ? cfg.smart.answerChannelIds.includes(chan.id) : HELP_NAME.test(chan.name) && !/ticket|staff|mod/i.test(chan.name);
  if (!inHelp) return false;
  if (Date.now() - (answered.get(message.channelId) ?? 0) < 20_000) return false; // don't flood a busy channel
  const [best] = relevantKnowledge(message.content, await guildKnowledge(message.guildId), 1, 0.7);
  if (!best) return false;
  answered.set(message.channelId, Date.now());
  void markUsed([best.id]);
  await message.reply({
    embeds: [brandEmbed(undefined, `**${best.question}**\n${best.answer}`, BRAND.info).setFooter({ text: "Answered from what staff said before · staff can still jump in" })],
    allowedMentions: { repliedUser: false, parse: [] },
  }).catch(() => undefined);
  return true;
}

// ───────── Translate & catch up ─────────

async function aiFor(member: GuildMember) {
  const cfg = await getGuildConfig(member.guild.id);
  const ai = await resolveAIClient(member.guild.id, cfg.ai.providerId);
  if (!ai) throw new Error("No AI provider is set up — add one in the dashboard → Settings → AI.");
  return { cfg, ai };
}

const LANG: Record<string, string> = { "en-US": "English", "en-GB": "English", de: "German", fr: "French", "es-ES": "Spanish", "es-419": "Spanish", "pt-BR": "Portuguese", it: "Italian", nl: "Dutch", pl: "Polish", ru: "Russian", uk: "Ukrainian", tr: "Turkish", sv: "Swedish", da: "Danish", no: "Norwegian", fi: "Finnish", cs: "Czech", ro: "Romanian", hu: "Hungarian", el: "Greek", bg: "Bulgarian", ja: "Japanese", ko: "Korean", "zh-CN": "Simplified Chinese", "zh-TW": "Traditional Chinese", hi: "Hindi", th: "Thai", vi: "Vietnamese", id: "Indonesian", lt: "Lithuanian", hr: "Croatian", he: "Hebrew", ar: "Arabic" };
export const languageOf = (locale: string) => LANG[locale] ?? LANG[locale.split("-")[0]] ?? "English";

/** Translates a message into the reader's own Discord language. */
export async function translateFor(member: GuildMember, locale: string, text: string): Promise<string> {
  const { ai } = await aiFor(member);
  const lang = languageOf(locale);
  const r = await ai.complete([
    { role: "system", content: `Translate the user's message into ${lang}. Keep emoji, mentions, links and formatting. If it is already in ${lang}, explain any slang or abbreviations briefly instead. Reply with the translation only.` },
    { role: "user", content: text.slice(0, 3000) },
  ], { maxTokens: 700, signal: AbortSignal.timeout(60_000) });
  await recordAIUsage({ guildId: member.guild.id, userId: member.id, feature: "translate", inputTokens: r.inputTokens, outputTokens: r.outputTokens, providerKind: ai.config.kind });
  return r.text.trim();
}

/** "What did I miss?" — summarises a channel since your last message (or from a chosen message). */
export async function catchUp(member: GuildMember, channel: TextBasedChannel, from?: Message): Promise<{ text: string; count: number; since: Date | null }> {
  const { ai } = await aiFor(member);
  const all: Message[] = [];
  let before: string | undefined;
  for (let i = 0; i < 3; i++) {
    const batch = await channel.messages.fetch({ limit: 100, before }).catch(() => null);
    if (!batch?.size) break;
    all.push(...batch.values()); before = batch.last()!.id;
    if (from && batch.has(from.id)) break;
  }
  all.reverse(); // oldest first
  let start: number;
  if (from) start = Math.max(0, all.findIndex((m) => m.id === from.id));
  else {
    const mine = all.map((m) => m.author.id).lastIndexOf(member.id);
    start = mine >= 0 ? mine + 1 : Math.max(0, all.length - 100);
  }
  const missed = all.slice(start).filter((m) => !m.author.bot && (m.content || m.attachments.size));
  if (missed.length < 3) return { text: "", count: missed.length, since: null };
  const transcript = missed.map((m) => `${m.member?.displayName ?? m.author.username}: ${m.content.slice(0, 300)}${m.attachments.size ? " [attachment]" : ""}`).join("\n").slice(-14000);
  const msgs: ChatMessage[] = [
    { role: "system", content: `You catch someone up on a Discord conversation they missed in "${member.guild.name}". Write 3–7 short bullet points: what was discussed, any decisions or announcements, anything that mentions or asks ${member.displayName}, and open questions. Use people's names. No preamble, don't invent anything.` },
    { role: "user", content: transcript },
  ];
  const r = await ai.complete(msgs, { maxTokens: 500, signal: AbortSignal.timeout(90_000) });
  await recordAIUsage({ guildId: member.guild.id, userId: member.id, feature: "catchup", inputTokens: r.inputTokens, outputTokens: r.outputTokens, providerKind: ai.config.kind });
  return { text: r.text.trim(), count: missed.length, since: missed[0].createdAt };
}

export function smartError(err: unknown): string {
  log.warn({ err }, "smart feature failed");
  return (err as Error).message?.slice(0, 300) || "Something went wrong.";
}
