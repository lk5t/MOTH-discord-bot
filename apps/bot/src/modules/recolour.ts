import { ChannelType, EmbedBuilder, PermissionFlagsBits, type Guild, type TextChannel } from "discord.js";
import { followsAccent } from "../lib/embeds.js";
import { log } from "../context.js";

/**
 * The accent colour changed: repaint MOTH's own panels and posts — Verify,
 * tickets, role menus, rules, FAQ, applications — so the whole server
 * matches. Log channels are skipped (history stays as it was).
 */
const running = new Set<string>();
export async function recolourPanels(guild: Guild, previous: number | undefined, accent: number): Promise<number> {
  if (running.has(guild.id)) return 0;
  running.add(guild.id);
  let edited = 0;
  try {
    const me = guild.members.me!;
    const chans = guild.channels.cache.filter((c) => (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement)
      && !/log|transcript|audit/i.test(c.name) && !!c.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory])) as Map<string, TextChannel>;
    for (const ch of chans.values()) {
      const msgs = await ch.messages.fetch({ limit: 50 }).catch(() => null);
      for (const m of msgs?.values() ?? []) {
        if (m.author.id !== guild.client.user.id || !m.embeds.length) continue;
        if (!m.embeds.some((e) => followsAccent(e.color, previous) && e.color !== accent)) continue;
        const embeds = m.embeds.map((e) => followsAccent(e.color, previous) ? new EmbedBuilder(e.toJSON()).setColor(accent) : e);
        await m.edit({ embeds }).then(() => edited++).catch(() => undefined);
        if (edited >= 150) return edited;
      }
    }
  } catch (err) { log.warn({ err, guild: guild.id }, "recolour failed"); }
  finally { running.delete(guild.id); }
  if (edited) log.info({ guild: guild.id, edited }, "panels recoloured to the new accent");
  return edited;
}
