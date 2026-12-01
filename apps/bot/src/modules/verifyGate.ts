import { PermissionFlagsBits, type Guild } from "discord.js";
import { and, eq } from "drizzle-orm";
import { featureState, getDb, getGuildConfig } from "@moth/core";
import { gateUnverified, runSetup } from "./setup.js";
import { publishVerification } from "./welcome.js";
import { sendLog } from "../lib/logs.js";
import { brandEmbed, BRAND } from "../lib/embeds.js";
import { log } from "../context.js";
import { architectBusy } from "./autopilot.js";

/**
 * Verification is required: nobody sees any channel except #verify until they
 * verify. This keeps it that way — sets verification up if it's missing,
 * rebuilds the channel/role if they're deleted, locks every new or reopened
 * channel straight away, and makes sure the Verify button is there.
 */

const busy = new Set<string>();
const timers = new Map<string, NodeJS.Timeout>();

/** Debounced enforcement (channel/role events come in bursts). */
export function scheduleGate(guild: Guild, reason: string, delayMs = 1500) {
  clearTimeout(timers.get(guild.id));
  timers.set(guild.id, setTimeout(() => { timers.delete(guild.id); void enforceVerification(guild, reason).catch((err) => log.warn({ err, guild: guild.id }, "verification gate failed")); }, delayMs).unref());
}

export async function enforceVerification(guild: Guild, reason: string): Promise<string[]> {
  const actions: string[] = [];
  const cfg = await getGuildConfig(guild.id);
  if (!cfg.verification.required || busy.has(guild.id)) return actions;
  if (architectBusy.has(guild.id)) { scheduleGate(guild, reason, 30_000); return actions; } // the Architect gates its own changes
  const me = guild.members.me;
  if (!me?.permissions.has([PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles])) return actions;
  busy.add(guild.id);
  try {
    const v = cfg.verification;
    const roleOk = !!v.verifiedRoleId && guild.roles.cache.has(v.verifiedRoleId);
    const chanOk = !!v.channelId && guild.channels.cache.has(v.channelId);
    if (!v.enabled || !roleOk || !chanOk) {
      const firstTime = !(await flag(guild.id));
      const res = await runSetup(guild, ["verification"], { skipBackup: !firstTime });
      if (res.errors.length) { actions.push(...res.errors.map((e) => `⚠️ ${e}`)); return actions; }
      actions.push(firstTime ? "Turned on verification — new members now see only #verify until they verify" : "Rebuilt the verification gate (its channel or role was missing)");
      if (firstTime) {
        await setFlag(guild.id);
        // Everyone already here keeps access — only newcomers have to verify.
        const n = await grandfather(guild);
        if (n) actions.push(`Gave ${n} existing member(s) the Verified role so nobody here gets locked out`);
      }
    } else {
      const n = await gateUnverified(guild, v.verifiedRoleId!, v.channelId!);
      if (n) actions.push(`Locked ${n} channel(s) behind verification`);
      if (await panelMissing(guild, v.channelId!)) { await publishVerification(guild).catch(() => undefined); actions.push("Re-posted the Verify button in #verify"); }
    }
  } finally { busy.delete(guild.id); }
  if (actions.length) {
    log.info({ guild: guild.id, reason, actions }, "verification gate enforced");
    await sendLog(guild, "security", brandEmbed("✅ Verification gate", actions.map((a) => `• ${a}`).join("\n"), BRAND.info).setFooter({ text: `Trigger: ${reason}` })).catch(() => undefined);
  }
  return actions;
}

async function grandfather(guild: Guild): Promise<number> {
  const cfg = await getGuildConfig(guild.id);
  const roleId = cfg.verification.verifiedRoleId;
  if (!roleId || !guild.roles.cache.get(roleId)?.editable) return 0;
  await guild.members.fetch().catch(() => undefined);
  let n = 0;
  for (const m of guild.members.cache.values()) {
    if (m.roles.cache.has(roleId)) continue;
    await m.roles.add(roleId, "Already a member when verification was turned on").then(() => n++).catch(() => undefined);
  }
  return n;
}

async function panelMissing(guild: Guild, channelId: string): Promise<boolean> {
  const ch = guild.channels.cache.get(channelId);
  if (!ch?.isTextBased()) return false;
  const msgs = await ch.messages.fetch({ limit: 20 }).catch(() => null);
  if (!msgs) return false;
  return !msgs.some((m) => m.author.id === guild.client.user.id && m.components.some((row) => "components" in row && row.components.some((c) => "customId" in c && c.customId?.startsWith("moth:verify"))));
}

const KEY = "verification:grandfathered";
async function flag(guildId: string) {
  const [r] = await getDb().select().from(featureState).where(and(eq(featureState.guildId, guildId), eq(featureState.key, KEY)));
  return !!r;
}
async function setFlag(guildId: string) {
  await getDb().insert(featureState).values({ guildId, key: KEY, value: { at: new Date().toISOString() } as never }).onConflictDoNothing();
}

/** All servers, one at a time. */
export async function enforceAll(guilds: Iterable<Guild>) {
  for (const g of guilds) await enforceVerification(g, "regular check").catch((err) => log.warn({ err, guild: g.id }, "verification gate failed"));
}
