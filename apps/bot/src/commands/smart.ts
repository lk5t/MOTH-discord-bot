import { ApplicationCommandType, ContextMenuCommandBuilder, SlashCommandBuilder } from "discord.js";
import { getGuildConfig } from "@moth/core";
import type { MessageMenu, SlashCommand } from "./types.js";
import { brandEmbed, BRAND, fail } from "../lib/embeds.js";
import { catchUp, languageOf, smartError, translateFor } from "../modules/smart.js";
import { setAfk } from "../modules/auto.js";

const ago = (d: Date) => `<t:${Math.floor(d.getTime() / 1000)}:R>`;

export const smartCommands: SlashCommand[] = [{
  data: new SlashCommandBuilder().setName("afk").setDescription("Away for a bit? MOTH tells anyone who pings you, and clears it when you're back").setDMPermission(false)
    .addStringOption((o) => o.setName("reason").setDescription("e.g. at work, sleeping, back in 1h").setMaxLength(200)).toJSON(),
  async execute(i) {
    const cfg = await getGuildConfig(i.guildId);
    if (!cfg.auto.afk) return void i.reply({ embeds: [fail("AFK is turned off on this server.")], ephemeral: true });
    const reason = i.options.getString("reason") ?? "";
    setAfk(i.guildId, i.user.id, reason);
    await i.reply({ embeds: [brandEmbed(undefined, `💤 You're AFK${reason ? `: ${reason}` : ""}. I'll let people know if they ping you, and clear it when you next talk.`, BRAND.info)], ephemeral: true });
  },
}, {
  data: new SlashCommandBuilder().setName("catchup").setDescription("What did I miss here? A quick summary since your last message").setDMPermission(false).toJSON(),
  async execute(i) {
    const cfg = await getGuildConfig(i.guildId);
    if (!cfg.smart.catchup || !i.channel) return void i.reply({ embeds: [fail("Catch-up is turned off on this server.")], ephemeral: true });
    await i.deferReply({ ephemeral: true });
    try {
      const r = await catchUp(i.member, i.channel);
      if (!r.text) return void i.editReply({ embeds: [brandEmbed(undefined, "You're all caught up — barely anything happened since your last message. ✨", BRAND.success)] });
      await i.editReply({ embeds: [brandEmbed(`📬 What you missed in #${"name" in i.channel ? i.channel.name : "here"}`, `${r.text.slice(0, 3900)}\n\n-# Since ${ago(r.since!)}`, BRAND.info).setFooter({ text: `${r.count} messages · AI summary` })] });
    } catch (err) { await i.editReply({ embeds: [fail(smartError(err))] }); }
  },
}];

export const messageMenus: MessageMenu[] = [
  {
    data: new ContextMenuCommandBuilder().setName("Translate").setType(ApplicationCommandType.Message).setDMPermission(false).toJSON(),
    async execute(i) {
      const cfg = await getGuildConfig(i.guildId);
      if (!cfg.smart.translate) return void i.reply({ embeds: [fail("Translate is turned off on this server.")], ephemeral: true });
      const text = i.targetMessage.content || i.targetMessage.embeds.map((e) => [e.title, e.description].filter(Boolean).join("\n")).join("\n");
      if (!text.trim()) return void i.reply({ embeds: [fail("That message has no text to translate.")], ephemeral: true });
      await i.deferReply({ ephemeral: true });
      try {
        const out = await translateFor(i.member, i.locale, text);
        await i.editReply({ embeds: [brandEmbed(`🌍 In ${languageOf(i.locale)}`, out.slice(0, 4000), BRAND.info).setAuthor({ name: i.targetMessage.member?.displayName ?? i.targetMessage.author.username, iconURL: i.targetMessage.author.displayAvatarURL() }).setFooter({ text: "Translated into your Discord language · AI" })] });
      } catch (err) { await i.editReply({ embeds: [fail(smartError(err))] }); }
    },
  },
  {
    data: new ContextMenuCommandBuilder().setName("Catch me up from here").setType(ApplicationCommandType.Message).setDMPermission(false).toJSON(),
    async execute(i) {
      const cfg = await getGuildConfig(i.guildId);
      if (!cfg.smart.catchup || !i.channel) return void i.reply({ embeds: [fail("Catch-up is turned off on this server.")], ephemeral: true });
      await i.deferReply({ ephemeral: true });
      try {
        const r = await catchUp(i.member, i.channel, i.targetMessage);
        if (!r.text) return void i.editReply({ embeds: [brandEmbed(undefined, "Only a couple of messages since then — nothing to summarise.", BRAND.info)] });
        await i.editReply({ embeds: [brandEmbed("📬 Since that message", r.text.slice(0, 4000), BRAND.info).setFooter({ text: `${r.count} messages · AI summary` })] });
      } catch (err) { await i.editReply({ embeds: [fail(smartError(err))] }); }
    },
  },
];
