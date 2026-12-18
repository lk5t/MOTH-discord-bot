import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, SlashCommandBuilder } from "discord.js";
import { getGuildConfig } from "@moth/core";
import { env } from "../env.js";
import { accentColor } from "../lib/embeds.js";
import { accessLevel, type AccessLevel } from "../lib/permissions.js";
import { shortcuts } from "../lib/shortcuts.js";
import type { SlashCommand } from "./types.js";

export function quickPanel(id: string, level: AccessLevel, leveling: boolean, ai: boolean) {
  const admin = level === "admin" || level === "owner";
  const links = ["`/profile`", "`/server`"];
  if (leveling) links.push("`/rank`");
  if (ai) links.push("`/ask`");
  const staff = admin || level === "moderator" ? "\n**Staff**   `/case view`  ·  `/history`" : "";
  const card = new ContainerBuilder().setAccentColor(accentColor())
    .addTextDisplayComponents(t => t.setContent(shortcuts(id, `## 🦋 MOTH\n${links.join("  ·  ")}${staff}`)));
  if (admin && /^https?:\/\//.test(env.DASHBOARD_URL)) {
    const dashboard = new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Dashboard")
      .setURL(`${env.DASHBOARD_URL.replace(/\/$/, "")}/dashboard/${id}`);
    card.addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(dashboard));
  }
  return { components: [card], flags: MessageFlags.IsComponentsV2 as const };
}

export const moth: SlashCommand = {
  data: new SlashCommandBuilder().setName("moth").setDescription("Show your shortcuts").setDMPermission(false).toJSON(),
  async execute(i) {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const cfg = await getGuildConfig(i.guildId);
    await i.editReply(quickPanel(i.guildId, await accessLevel(i.member), cfg.leveling.enabled, cfg.ai.enabled));
  },
};
