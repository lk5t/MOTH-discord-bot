import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, getGuildConfig, guilds, randomToken } from "@moth/core";
import { oauthUrl } from "@/lib/discord";
import { env } from "@/lib/env";

/** "Back me up": a member signs in with Discord and grants "join servers for you" (from the backup panel). */
export async function GET(req: Request) {
  const base = env().DASHBOARD_URL.replace(/\/$/, "");
  const guildId = new URL(req.url).searchParams.get("guild") ?? "";
  const fail = (m: string) => NextResponse.redirect(`${base}/verified?${new URLSearchParams({ status: "error", message: m })}`);
  if (!/^\d{15,22}$/.test(guildId)) return fail("Invalid backup link.");
  const [g] = await getDb().select().from(guilds).where(eq(guilds.id, guildId));
  const cfg = g?.active ? await getGuildConfig(guildId) : null;
  if (!cfg) return fail("MOTH isn't in that server any more.");
  if (!cfg.memberBackup.selfBackup && !(cfg.verification.enabled && cfg.verification.mode === "oauth")) return fail("Member backup isn't enabled on this server.");
  const state = randomToken(16);
  const res = NextResponse.redirect(oauthUrl(state, "identify guilds.join"));
  res.cookies.set("moth_oauth_state", JSON.stringify({ state, next: "/", verify: guildId, backupOnly: true }), { httpOnly: true, sameSite: "lax", secure: base.startsWith("https://"), maxAge: 600, path: "/" });
  return res;
}
