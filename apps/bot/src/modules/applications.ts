import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, PermissionFlagsBits, TextInputBuilder, TextInputStyle,
  type Guild, type GuildMember, type TextChannel,
} from "discord.js";
import { and, desc, eq, gte } from "drizzle-orm";
import { applicationForms, applications, getDb, getGuildConfig, truncate } from "@moth/core";
import { cid, type ComponentHandler } from "../commands/types.js";
import { brandEmbed, fail, ok, BRAND } from "../lib/embeds.js";

/** Staff / role applications: a panel button opens a form, staff accept or deny in a review channel. */

type Form = typeof applicationForms.$inferSelect;

export async function publishApplicationPanel(guild: Guild, formId: string) {
  const db = getDb();
  const [form] = await db.select().from(applicationForms).where(and(eq(applicationForms.id, formId), eq(applicationForms.guildId, guild.id)));
  if (!form) throw new Error("Form not found");
  if (!form.panelChannelId) throw new Error("Choose a channel for the Apply button first");
  const ch = guild.channels.cache.get(form.panelChannelId);
  if (!ch?.isTextBased() || !("send" in ch)) throw new Error("Panel channel not found");
  const cfg = await getGuildConfig(guild.id);
  const payload = {
    embeds: [brandEmbed(`📝 ${form.name}`, form.description || "Press **Apply** to fill in a short form. Staff will review it and get back to you.", Number.parseInt(cfg.general.accentColor.slice(1), 16))],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(cid("app", "open", form.id)).setLabel("Apply").setEmoji("📝").setStyle(ButtonStyle.Success))],
  };
  const existing = form.panelMessageId ? await ch.messages.fetch(form.panelMessageId).catch(() => null) : null;
  const msg = existing ? await existing.edit(payload) : await ch.send(payload);
  await db.update(applicationForms).set({ panelMessageId: msg.id }).where(eq(applicationForms.id, form.id));
  return { messageId: msg.id };
}

async function isReviewer(member: GuildMember, form: Form) {
  return member.permissions.has(PermissionFlagsBits.ManageGuild) || member.roles.cache.some((r) => form.reviewerRoleIds.includes(r.id));
}

function reviewRow(appId: number, disabled = false) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(cid("app", "accept", appId)).setLabel("Accept").setEmoji("✅").setStyle(ButtonStyle.Success).setDisabled(disabled),
    new ButtonBuilder().setCustomId(cid("app", "deny", appId)).setLabel("Deny").setEmoji("✖️").setStyle(ButtonStyle.Danger).setDisabled(disabled),
  );
}

export const applicationComponents: ComponentHandler = {
  prefix: "app",
  async handle(i, [action, id]) {
    const db = getDb();
    if (action === "open" && i.isButton()) {
      const [form] = await db.select().from(applicationForms).where(and(eq(applicationForms.id, id), eq(applicationForms.guildId, i.guildId)));
      if (!form?.enabled) return i.reply({ embeds: [fail("Applications for this are closed.")], ephemeral: true });
      const [pending] = await db.select().from(applications).where(and(eq(applications.formId, form.id), eq(applications.userId, i.user.id), eq(applications.status, "pending")));
      if (pending) return i.reply({ embeds: [fail("You already have an application waiting for review.")], ephemeral: true });
      if (form.cooldownDays) {
        const [recent] = await db.select().from(applications).where(and(eq(applications.formId, form.id), eq(applications.userId, i.user.id), gte(applications.createdAt, new Date(Date.now() - form.cooldownDays * 86_400_000)))).orderBy(desc(applications.createdAt)).limit(1);
        if (recent) return i.reply({ embeds: [fail(`You can apply again <t:${Math.floor((recent.createdAt.getTime() + form.cooldownDays * 86_400_000) / 1000)}:R>.`)], ephemeral: true });
      }
      const modal = new ModalBuilder().setCustomId(cid("app", "submit", form.id)).setTitle(truncate(form.name, 45));
      for (const [n, q] of form.questions.slice(0, 5).entries()) {
        const input = new TextInputBuilder().setCustomId(`q${n}`).setLabel(truncate(q.label, 45))
          .setStyle(q.long ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(q.required ?? true).setMaxLength(q.long ? 1500 : 200);
        if (q.placeholder) input.setPlaceholder(truncate(q.placeholder, 100));
        modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
      }
      return i.showModal(modal);
    }
    if (action === "submit" && i.isModalSubmit()) {
      const [form] = await db.select().from(applicationForms).where(and(eq(applicationForms.id, id), eq(applicationForms.guildId, i.guildId)));
      if (!form) return i.reply({ embeds: [fail("This form no longer exists.")], ephemeral: true });
      const answers = form.questions.slice(0, 5).map((q, n) => ({ question: q.label, answer: i.fields.getTextInputValue(`q${n}`) || "—" }));
      const [app] = await db.insert(applications).values({ guildId: i.guildId, formId: form.id, userId: i.user.id, username: i.user.username, answers }).returning();
      const review = form.reviewChannelId ? i.guild.channels.cache.get(form.reviewChannelId) as TextChannel | undefined : undefined;
      if (review?.isTextBased()) {
        const e = brandEmbed(`📝 ${form.name} · #${app.id}`, `<@${i.user.id}> \`${i.user.username}\` · account created <t:${Math.floor(i.user.createdTimestamp / 1000)}:R> · joined <t:${Math.floor((i.member.joinedTimestamp ?? Date.now()) / 1000)}:R>`)
          .setThumbnail(i.user.displayAvatarURL()).addFields(answers.map((a) => ({ name: truncate(a.question, 256), value: truncate(a.answer, 1024) })));
        const msg = await review.send({ embeds: [e], components: [reviewRow(app.id)], allowedMentions: { parse: [] } });
        await db.update(applications).set({ messageId: msg.id }).where(eq(applications.id, app.id));
      }
      return i.reply({ embeds: [ok("Application sent! You'll get a DM when staff have reviewed it.")], ephemeral: true });
    }
    // Review actions
    const [app] = await db.select().from(applications).where(and(eq(applications.id, Number(id)), eq(applications.guildId, i.guildId)));
    if (!app) return i.reply({ embeds: [fail("Application not found.")], ephemeral: true });
    const [form] = await db.select().from(applicationForms).where(eq(applicationForms.id, app.formId));
    if (!form || !(await isReviewer(i.member, form))) return i.reply({ embeds: [fail("You can't review applications.")], ephemeral: true });
    if (app.status !== "pending") return i.reply({ embeds: [fail(`Already ${app.status}.`)], ephemeral: true });
    if ((action === "accept" || action === "deny") && i.isButton()) {
      return i.showModal(new ModalBuilder().setCustomId(cid("app", action === "accept" ? "accepted" : "denied", app.id)).setTitle(action === "accept" ? "Accept application" : "Deny application")
        .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("reason").setLabel("Message to the applicant (optional)").setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(800))));
    }
    if ((action === "accepted" || action === "denied") && i.isModalSubmit()) {
      const reason = i.fields.getTextInputValue("reason").trim() || null;
      await db.update(applications).set({ status: action === "accepted" ? "accepted" : "denied", reviewerId: i.user.id, reason, decidedAt: new Date() }).where(eq(applications.id, app.id));
      let roleNote = "";
      if (action === "accepted" && form.acceptRoleIds.length) {
        const member = await i.guild.members.fetch(app.userId).catch(() => null);
        if (member) { await member.roles.add(form.acceptRoleIds.filter((r) => i.guild.roles.cache.get(r)?.editable), `Application #${app.id} accepted`).catch(() => undefined); roleNote = ` · roles given`; }
        else roleNote = " · they've left the server";
      }
      const user = await i.client.users.fetch(app.userId).catch(() => null);
      await user?.send({ embeds: [brandEmbed(action === "accepted" ? `✅ Your ${form.name} was accepted` : `Your ${form.name} wasn't accepted`, `**${i.guild.name}**${reason ? `\n\n${reason}` : ""}`, action === "accepted" ? BRAND.success : BRAND.danger)] }).catch(() => undefined);
      if (i.message) {
        const e = i.message.embeds[0];
        await i.message.edit({ embeds: e ? [{ ...e.toJSON(), color: action === "accepted" ? BRAND.success : BRAND.danger, footer: { text: `${action === "accepted" ? "Accepted" : "Denied"} by ${i.user.username}${reason ? ` — ${truncate(reason, 150)}` : ""}` } }] : [], components: [reviewRow(app.id, true)] }).catch(() => undefined);
      }
      return i.reply({ embeds: [ok(`Application #${app.id} ${action}${roleNote}.`)], ephemeral: true });
    }
  },
};
