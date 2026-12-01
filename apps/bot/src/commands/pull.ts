import { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits, SlashCommandBuilder, type Guild, type User } from "discord.js";
import { ownerIds } from "@moth/core";
import { cid, type ComponentHandler, type SlashCommand } from "./types.js";
import { brandEmbed, BRAND, fail, ok } from "../lib/embeds.js";
import { backupCount, controlPull, pullStatus, startPull } from "../modules/memberBackup.js";
import { respond } from "../lib/util.js";
import { env } from "../env.js";

/**
 * /pull to:<invite link> — pulls everyone backed up from this server into the
 * server the invite points to. Server owner only.
 */

const addBotUrl = (guildId: string) => `https://discord.com/oauth2/authorize?${new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, scope: "bot applications.commands", permissions: "8", guild_id: guildId, disable_guild_select: "true" })}`;
const isOwner = (guild: Guild, user: User) => guild.ownerId === user.id || ownerIds(env).has(user.id);
const dashboard = (guildId: string) => `${env.DASHBOARD_URL.replace(/\/$/, "")}/dashboard/${guildId}/pull`;

/** Checks the target and starts the pull; returns the message to show. */
async function go(source: Guild, user: User, targetId: string, opts: { restoreRoles: boolean; dm: boolean }) {
  const target = source.client.guilds.cache.get(targetId);
  if (!target) return { embeds: [brandEmbed("Step 1 · Add MOTH to that server", "MOTH has to be in the new server to add people to it. Add it, then press **Pull now**.", BRAND.warning)],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(addBotUrl(targetId)).setLabel("Add MOTH"),
      new ButtonBuilder().setCustomId(cid("pull", "go", targetId, opts.restoreRoles ? 1 : 0, opts.dm ? 1 : 0)).setLabel("Pull now").setEmoji("⚡").setStyle(ButtonStyle.Success))] };
  const there = await target.members.fetch(user.id).catch(() => null);
  if (!there?.permissions.has(PermissionFlagsBits.ManageGuild)) return { embeds: [fail(`You need **Manage Server** in **${target.name}** to pull members into it.`)], components: [] };
  const st = await startPull(target, source.id, { restoreRoles: opts.restoreRoles, restoreNicknames: true, dm: opts.dm }, user.id);
  return { embeds: [brandEmbed(`⚡ Pulling members into ${target.name}`, `Adding **${st.total}** members backed up from **${source.name}**${st.already ? ` (${st.already} are already there)` : ""}.\n\nIt runs in the background — use \`/pull status\` here, or follow it live on the dashboard.`, BRAND.success)],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(dashboard(source.id)).setLabel("Open Member Pull"))] };
}

export const pullCommands: SlashCommand[] = [{
  data: new SlashCommandBuilder().setName("pull").setDescription("Pull backed-up members into a server (owner only)")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator).setDMPermission(false)
    .addSubcommand((s) => s.setName("to").setDescription("Pull everyone backed up here into the server an invite link points to")
      .addStringOption((o) => o.setName("invite").setDescription("Invite link to the server, e.g. https://discord.gg/abc123").setRequired(true).setMaxLength(200))
      .addBooleanOption((o) => o.setName("restore_roles").setDescription("Give back roles that exist there with the same name (default: yes)"))
      .addBooleanOption((o) => o.setName("dm").setDescription("DM members a welcome after adding them (default: yes)")))
    .addSubcommand((s) => s.setName("status").setDescription("How the last pull is going, and how many members are backed up"))
    .addSubcommand((s) => s.setName("stop").setDescription("Stop a running pull (members already added stay)")
      .addStringOption((o) => o.setName("invite").setDescription("Invite link of the server being pulled into (default: this server)").setMaxLength(200)))
    .toJSON(),
  access: "admin",
  async execute(i) {
    if (!isOwner(i.guild, i.user)) return void i.reply({ embeds: [fail("Only the server owner can pull members.")], ephemeral: true });
    const sub = i.options.getSubcommand();
    const resolveInvite = async (link: string) => {
      const inv = await i.client.fetchInvite(link.trim()).catch(() => null);
      if (!inv?.guild) throw new Error("That invite is invalid, expired, or not for a server.");
      return { id: inv.guild.id, name: inv.guild.name };
    };
    await i.deferReply({ ephemeral: true });
    try {
      if (sub === "status") {
        const b = await backupCount(i.guildId);
        const st = await pullStatus(i.guildId);
        return void i.editReply({ embeds: [brandEmbed("🛡️ Member backup", `**${b?.active ?? 0}** members backed up from ${i.guild.name}${(b?.total ?? 0) > (b?.active ?? 0) ? ` · ${(b?.total ?? 0) - (b?.active ?? 0)} withdrew access` : ""}.${st ? `\n\n**Last pull into this server** — ${st.status}\n${st.added} added · ${st.already} already here${st.revoked ? ` · ${st.revoked} withdrew` : ""}${st.failed ? ` · ${st.failed} failed` : ""} · of ${st.total + st.already}` : ""}\n\nPulled into another server? Check it with \`/pull status\` there, or on the dashboard.`, BRAND.info)] });
      }
      if (sub === "stop") {
        const link = i.options.getString("invite");
        const target = link ? await resolveInvite(link) : { id: i.guildId, name: i.guild.name };
        if (!i.client.guilds.cache.has(target.id)) throw new Error("MOTH isn't in that server.");
        const st = await controlPull(target.id, "cancel");
        return void i.editReply({ embeds: [ok(st ? `Stopped. ${st.added} members were added to ${target.name}.` : "Nothing was running.")] });
      }
      const target = await resolveInvite(i.options.getString("invite", true));
      const b = await backupCount(i.guildId);
      if (!b?.active) throw new Error("Nobody is backed up from this server yet. Turn on Verify with Discord, or post a “Back me up” button from the dashboard → Member Pull.");
      await i.editReply(await go(i.guild, i.user, target.id, { restoreRoles: i.options.getBoolean("restore_roles") ?? true, dm: i.options.getBoolean("dm") ?? true }));
    } catch (err) { await i.editReply({ embeds: [fail((err as Error).message.slice(0, 500))], components: [] }); }
  },
}];

export const pullComponents: ComponentHandler = {
  prefix: "pull",
  async handle(i, [action, targetId, roles, dm]) {
    if (action !== "go") return;
    if (!isOwner(i.guild, i.user)) return respond(i, { embeds: [fail("Only the server owner can pull members.")], ephemeral: true });
    await i.deferUpdate();
    try { await i.editReply(await go(i.guild, i.user, targetId, { restoreRoles: roles === "1", dm: dm === "1" })); }
    catch (err) { await i.editReply({ embeds: [fail((err as Error).message.slice(0, 500))], components: [] }); }
  },
};
