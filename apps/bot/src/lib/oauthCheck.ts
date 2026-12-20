import { discordCallback } from "@moth/core";
import { Routes, type Client, type Guild } from "discord.js";
import { env } from "../env.js";
import { sendLog } from "./logs.js";
import { brandEmbed, BRAND } from "./embeds.js";

/**
 * "Verify with Discord" only works when the dashboard's callback URL is
 * registered in the Developer Portal and the client secret is set. If it
 * isn't, verifying would fail with "Invalid OAuth2 redirect_uri" and lock
 * people out — so MOTH checks first and falls back to a plain button.
 */

export const redirectUri = () => discordCallback(env.DASHBOARD_URL);
let cache: { at: number; ready: boolean; reason: string } | null = null;

export async function oauthStatus(client: Client, fresh = false): Promise<{ ready: boolean; reason: string; redirect: string }> {
  const redirect = redirectUri();
  if (!fresh && cache && Date.now() - cache.at < (cache.ready ? 10 : 2) * 60_000) return { ready: cache.ready, reason: cache.reason, redirect };
  let ready = true, reason = "";
  if (!env.DISCORD_CLIENT_SECRET) { ready = false; reason = "DISCORD_CLIENT_SECRET is missing — run `sudo moth update`."; }
  else if (/^https?:\/\/(localhost|127\.0\.0\.1)/.test(env.DASHBOARD_URL)) { ready = false; reason = `DASHBOARD_URL is ${env.DASHBOARD_URL}, which members can't reach. Run \`sudo moth update\`.`; }
  else {
    try {
      const app = (await client.rest.get(Routes.currentApplication())) as { redirect_uris?: string[] };
      if (!(app.redirect_uris ?? []).includes(redirect)) { ready = false; reason = `Add ${redirect} in the Discord Developer Portal → your app → OAuth2 → Redirects, then press Save Changes.`; }
    } catch { /* Discord unreachable — don't block verifying on that */ }
  }
  cache = { at: Date.now(), ready, reason };
  return { ready, reason, redirect };
}

const warned = new Map<string, number>();
/** Tells staff (at most every 6 hours per server) that Verify with Discord needs fixing. */
export async function warnOAuthBroken(guild: Guild, reason: string) {
  if (Date.now() - (warned.get(guild.id) ?? 0) < 6 * 3_600_000) return;
  warned.set(guild.id, Date.now());
  await sendLog(guild, "security", brandEmbed("⚠️ “Verify with Discord” needs a fix", `Members were verified with a simple button instead (so nobody is locked out), but they **aren't being backed up**.\n\n**Fix:** ${reason}`, BRAND.warning)).catch(() => undefined);
}
