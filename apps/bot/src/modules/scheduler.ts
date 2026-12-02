import { Cron } from "croner";
import { freshenAllBackups } from "./memberBackup.js";
import { enforceAll } from "./verifyGate.js";
import { inviteCleanup, lonelyVoiceSweep, slowmodeSweep, ticketSweep, unverifiedSweep, weeklyReport } from "./auto.js";
import { and, eq, lte, sql } from "drizzle-orm";
import { getDb, getGuildConfig, scheduledJobs, tickets, dashboardSessions } from "@moth/core";
import { log, runtime } from "../context.js";
import { endDueGiveaways } from "./giveaways.js";
import { endDuePolls } from "./polls.js";
import { recoverExpiredRaids } from "./security.js";
import { executeModAction, expireTimeoutCases } from "./moderation.js";
import { autoCloseInactive } from "./tickets.js";
import { createBackup, pruneBackups } from "./backups.js";
import { resumeAutomation } from "./automation.js";
import { updateStatsChannels } from "./channelTools.js";
import { autopilotSweep, pruneSavedRoles } from "./autopilot.js";
import { pollFeeds } from "./feeds.js";
import { refreshPhishingList, syncTrustedRoles } from "./trust.js";
import { sendBumpReminder } from "./botTools.js";

/** Durable job runner (jobs live in Postgres, so they survive restarts) + periodic maintenance. */
async function runDueJobs() {
  const db = getDb();
  const jobs = await db.select().from(scheduledJobs).where(and(eq(scheduledJobs.done, false), lte(scheduledJobs.runAt, new Date()), sql`${scheduledJobs.attempts} < 5`)).limit(50);
  for (const job of jobs) {
    const guild = runtime.client?.guilds.cache.get(job.guildId);
    try {
      if (!guild) throw new Error("guild unavailable");
      const p = job.payload as Record<string, string>;
      if (job.kind === "unban") {
        const user = await guild.client.users.fetch(p.userId);
        await executeModAction({ guild, target: user, moderator: guild.client.user, type: "unban", reason: `Temporary ban expired (case #${p.caseNumber})`, automated: true });
      } else if (job.kind === "ticket-delete") {
        const ch = await guild.channels.fetch(p.channelId).catch(() => null);
        await ch?.delete("Ticket closed").catch(() => undefined);
        await db.update(tickets).set({ status: "archived", channelId: null }).where(eq(tickets.id, p.ticketId));
      } else if (job.kind === "unlock-channel") {
        const ch = guild.channels.cache.get(p.channelId);
        if (ch && !ch.isThread() && "permissionOverwrites" in ch) await ch.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: null, AddReactions: null, CreatePublicThreads: null, SendMessagesInThreads: null }, { reason: "Timed lock ended" });
      } else if (job.kind === "bump-reminder") {
        await sendBumpReminder(guild, p.channelId);
      } else if (job.kind === "automation-resume") {
        // Mark done first: a resumed run must never execute twice.
        await db.update(scheduledJobs).set({ done: true }).where(eq(scheduledJobs.id, job.id));
        void resumeAutomation(guild, job.payload as never).catch((err) => log.warn({ err, job: job.id }, "automation resume failed"));
        continue;
      }
      await db.update(scheduledJobs).set({ done: true }).where(eq(scheduledJobs.id, job.id));
    } catch (err) {
      await db.update(scheduledJobs).set({ attempts: job.attempts + 1, lastError: (err as Error).message, runAt: new Date(Date.now() + 60_000 * (job.attempts + 1)) }).where(eq(scheduledJobs.id, job.id));
    }
  }
}

const crons: Cron[] = [];
export function startScheduler(): void {
  const safe = (name: string, fn: () => Promise<unknown>) => async () => { try { await fn(); } catch (err) { log.warn({ err, task: name }, "scheduled task failed"); } };
  crons.push(
    new Cron("*/30 * * * * *", { protect: true }, safe("jobs", runDueJobs)),
    new Cron("*/30 * * * * *", { protect: true }, safe("giveaways+polls", async () => { await endDueGiveaways(); await endDuePolls(); })),
    new Cron("15 * * * * *", { protect: true }, safe("raid-recovery", async () => runtime.client && recoverExpiredRaids(runtime.client.guilds.cache))),
    new Cron("*/10 * * * *", { protect: true }, safe("stats-channels", () => updateStatsChannels())),
    new Cron("7,37 * * * *", { protect: true }, safe("autopilot", autopilotSweep)),
    new Cron("30 */2 * * * *", { protect: true }, safe("feeds", pollFeeds)),
    new Cron("41 4 * * *", { protect: true }, safe("saved-roles", pruneSavedRoles)),
    new Cron("23 5 * * *", { protect: true }, safe("phishing-list", refreshPhishingList)),
    new Cron("53 5 * * *", { protect: true }, safe("trusted-roles", async () => { for (const g of runtime.client?.guilds.cache.values() ?? []) await syncTrustedRoles(g); })),
    new Cron("*/5 * * * *", { protect: true }, safe("maintenance", async () => {
      await expireTimeoutCases();
      await getDb().delete(dashboardSessions).where(lte(dashboardSessions.expiresAt, new Date()));
      for (const g of runtime.client?.guilds.cache.values() ?? []) await autoCloseInactive(g);
    })),
    new Cron("11,26,41,56 * * * *", { protect: true }, safe("verification-gate", async () => runtime.client && enforceAll(runtime.client.guilds.cache.values()))),
    new Cron("0 */2 * * * *", { protect: true }, safe("auto-sweeps", async () => {
      const gs = [...(runtime.client?.guilds.cache.values() ?? [])];
      await slowmodeSweep(gs);
      for (const g of gs) { await ticketSweep(g).catch(() => undefined); await lonelyVoiceSweep(g).catch(() => undefined); }
    })),
    new Cron("19,49 * * * *", { protect: true }, safe("unverified", async () => { for (const g of runtime.client?.guilds.cache.values() ?? []) await unverifiedSweep(g).catch(() => undefined); })),
    new Cron("33 4 * * *", { protect: true }, safe("invite-cleanup", async () => { for (const g of runtime.client?.guilds.cache.values() ?? []) await inviteCleanup(g).catch(() => undefined); })),
    new Cron("13 9 * * 1", { protect: true }, safe("weekly-report", async () => { for (const g of runtime.client?.guilds.cache.values() ?? []) await weeklyReport(g).catch((err) => log.warn({ err, guild: g.id }, "weekly report failed")); })),
    new Cron("47 2 * * *", { protect: true }, safe("member-backups", async () => freshenAllBackups([...(runtime.client?.guilds.cache.keys() ?? [])]))),
    new Cron("17 3 * * *", { protect: true }, safe("daily-backups", async () => {
      for (const g of runtime.client?.guilds.cache.values() ?? []) {
        const cfg = await getGuildConfig(g.id);
        if (!cfg.backups.autoDaily) continue;
        await createBackup(g, `Daily backup ${new Date().toISOString().slice(0, 10)}`, "auto").catch((err) => log.warn({ err, guild: g.id }, "auto backup failed"));
        await pruneBackups(g.id, cfg.backups.keep);
      }
    })),
  );
}
export function stopScheduler() { crons.forEach((c) => c.stop()); }
