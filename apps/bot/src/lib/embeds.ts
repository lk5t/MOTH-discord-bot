import { EmbedBuilder, type APIEmbed, type BaseMessageOptions, type Guild, type GuildMember, type User } from "discord.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { getGuildConfig, hexToInt, renderMessage, type EmbedData, type MessageTemplate, type TemplateContext } from "@moth/core";

export const BRAND = { crimson: 0xdc143c, dark: 0x111111, success: 0x22c55e, warning: 0xf59e0b, danger: 0xdc143c, info: 0x3f3f46 };

/**
 * Per-server branding: everything MOTH sends while handling a server's event
 * uses that server's accent colour (and name/icon as the footer).
 */
const theme = new AsyncLocalStorage<{ accent: number; footer?: { text: string; iconURL?: string } }>();

type Themable = { id: string; name: string; iconURL(): string | null };
const themes = new Map<string, { accent: number; brand: boolean }>();

/** Loads (or reloads after a config change) a server's theme into the sync cache. */
export async function primeTheme(guildId: string) {
  const cfg = await getGuildConfig(guildId).catch(() => null);
  themes.set(guildId, { accent: hexToInt(cfg?.general.accentColor) ?? BRAND.crimson, brand: cfg?.general.brandFooter ?? true });
}
function themeOf(guild: Themable) {
  const t = themes.get(guild.id);
  if (!t) { void primeTheme(guild.id); return { accent: BRAND.crimson }; }
  return { accent: t.accent, footer: t.brand ? { text: guild.name.slice(0, 2048), iconURL: guild.iconURL() ?? undefined } : undefined };
}
/** Runs `fn` with the server's branding (sync — used around every Discord event). */
export function runThemed<T>(guild: Themable | null | undefined, fn: () => T): T {
  return guild ? theme.run(themeOf(guild), fn) : fn();
}
export async function withTheme<T>(guild: Themable | null | undefined, fn: () => Promise<T>): Promise<T> {
  if (guild && !themes.has(guild.id)) await primeTheme(guild.id);
  return runThemed(guild, fn);
}
export const accentColor = () => theme.getStore()?.accent ?? BRAND.crimson;

export function brandEmbed(title?: string, description?: string, color?: number): EmbedBuilder {
  const e = new EmbedBuilder().setColor(color ?? accentColor());
  const f = theme.getStore()?.footer;
  if (f) e.setFooter(f);
  if (title) e.setTitle(title.slice(0, 256));
  if (description) e.setDescription(description.slice(0, 4096));
  return e;
}

export const ok = (d: string) => brandEmbed(undefined, `✅ ${d}`, BRAND.success);
export const fail = (d: string) => brandEmbed(undefined, `❌ ${d}`, BRAND.danger);
export const info = (d: string) => brandEmbed(undefined, d, BRAND.info);

export function toApiEmbed(e: EmbedData): APIEmbed {
  const out: APIEmbed = {};
  if (e.title) out.title = e.title.slice(0, 256);
  if (e.description) out.description = e.description.slice(0, 4096);
  const c = hexToInt(e.color); if (c !== undefined) out.color = c;
  if (e.url) out.url = e.url;
  if (e.thumbnail && /^https?:\/\//.test(e.thumbnail)) out.thumbnail = { url: e.thumbnail };
  if (e.image && /^https?:\/\//.test(e.image)) out.image = { url: e.image };
  if (e.footer) out.footer = { text: e.footer.slice(0, 2048) };
  if (e.author) out.author = { name: e.author.slice(0, 256) };
  if (e.timestamp) out.timestamp = new Date().toISOString();
  if (e.fields?.length) out.fields = e.fields.slice(0, 25).map((f) => ({ name: f.name.slice(0, 256) || "​", value: f.value.slice(0, 1024) || "​", inline: f.inline }));
  return out;
}

export function templateContext(opts: { member?: GuildMember | null; user?: User | null; guild?: Guild | null; channel?: { id: string; name: string } | null; target?: GuildMember | User | null; args?: TemplateContext["args"]; vars?: TemplateContext["vars"] }): TemplateContext {
  const u = opts.member?.user ?? opts.user ?? null;
  const tUser = opts.target ? ("user" in opts.target ? opts.target.user : opts.target) : null;
  return {
    user: u ? { id: u.id, username: u.username, displayName: opts.member?.displayName ?? u.globalName ?? u.username, avatarUrl: u.displayAvatarURL({ size: 256 }), createdAt: u.createdAt, joinedAt: opts.member?.joinedAt ?? null } : undefined,
    target: tUser ? { id: tUser.id, username: tUser.username, displayName: tUser.globalName ?? tUser.username, avatarUrl: tUser.displayAvatarURL({ size: 256 }), createdAt: tUser.createdAt } : undefined,
    server: opts.guild ? { id: opts.guild.id, name: opts.guild.name, memberCount: opts.guild.memberCount, iconUrl: opts.guild.iconURL() } : undefined,
    channel: opts.channel ? { id: opts.channel.id, name: opts.channel.name } : undefined,
    args: opts.args, vars: opts.vars,
  };
}

/** Renders a MessageTemplate into Discord message options. Mentions are restricted to users by default. */
export function messagePayload(tpl: MessageTemplate, ctx: TemplateContext, allowRoleMentions = false): BaseMessageOptions {
  const r = renderMessage(tpl, ctx);
  const payload: BaseMessageOptions = { allowedMentions: { parse: allowRoleMentions ? ["users", "roles"] : ["users"] } };
  if (r.content) payload.content = r.content.slice(0, 2000);
  if (r.embed && (r.embed.title || r.embed.description || r.embed.fields?.length || r.embed.image)) payload.embeds = [toApiEmbed(r.embed)];
  if (!payload.content && !payload.embeds) payload.content = "​";
  return payload;
}
