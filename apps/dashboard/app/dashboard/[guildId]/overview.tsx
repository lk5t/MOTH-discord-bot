"use client";
import Link from "next/link";
import { useMemo } from "react";
import { setupRecommendations } from "@moth/core/shared";
import { useGuild, useGuildConfig } from "@/components/guild";
import { fmtNum, timeAgo, useApi, useLive } from "@/components/hooks";
import { Card, Chip, Empty, Skeleton, Stat } from "@/components/ui";
import { LineChart } from "@/components/charts";
import { I } from "@/components/icons";

type Overview = {
  live: { name: string; memberCount: number; boosts: number; premiumTier: number; channels: number; roles: number; botPermissions: Record<string, boolean> } | null;
  week: { messages: number; joins: number; leaves: number; cases: number };
  openTickets: number;
  recentCases: { id: number; caseNumber: number; type: string; targetTag: string | null; targetId: string; reason: string | null; automated: boolean; createdAt: string }[];
  recentSecurity: { id: number; type: string; severity: string; summary: string; createdAt: string }[];
  state: { raidMode: boolean; lockdown: boolean } | null;
  hourly: { hour: string; messages: number; joins: number; activeUsers: number }[];
};
type Report = { at: string; reason: string; actions: string[] };

const CASE_ICON: Record<string, string> = { ban: "🔨", kick: "👢", timeout: "⏱️", warn: "⚠️", automod: "🧹", unban: "♻️", note: "📝", untimeout: "⏱️", softban: "🔨" };

export function OverviewView() {
  const { guildId, can } = useGuild();
  const q = useApi<Overview>(`/api/guilds/${guildId}/overview`, { refreshMs: 60_000 });
  const auto = useApi<{ last: Report | null }>(can("admin") ? `/api/guilds/${guildId}/autopilot` : null, { refreshMs: 120_000 });
  useLive(guildId, ["analytics.tick", "member.joined", "member.left", "case.created", "security.event", "ticket.updated"], () => void q.reload());
  const cfg = useGuildConfig();
  const d = q.data;
  const recs = useMemo(() => (cfg.config && can("admin") ? setupRecommendations(cfg.config) : []), [cfg.config, can]);
  const important = recs.filter((r) => r.severity !== "low");
  const hourly = d?.hourly ?? [];
  const name = d?.live?.name ?? "your server";
  // One feed for everything that happened.
  const feed = [
    ...(d?.recentCases ?? []).map((c) => ({ key: `c${c.id}`, icon: CASE_ICON[c.type] ?? "🛡️", text: <><b>{c.targetTag ?? c.targetId}</b> {c.type === "automod" ? "was stopped by auto-mod" : `— ${c.type}`}{c.reason ? <span className="faint"> · {c.reason}</span> : null}</>, at: c.createdAt })),
    ...(d?.recentSecurity ?? []).map((e) => ({ key: `s${e.id}`, icon: ["high", "critical"].includes(e.severity) ? "🚨" : "🔐", text: <>{e.summary}</>, at: e.createdAt })),
    ...(auto.data?.last?.actions.length ? [{ key: "auto", icon: "🤖", text: <>Autopilot: {auto.data.last.actions.join(" · ")}</>, at: auto.data.last.at }] : []),
  ].sort((a, b) => +new Date(b.at) - +new Date(a.at)).slice(0, 8);

  if (q.error && !d) return <Card title="Overview unavailable">
    <p>{q.error}</p><button className="btn" onClick={()=>void q.reload()}>Try again</button>
  </Card>;
  return (
    <>
      <div className="overview-head">
        <div><div className="overview-kicker">Server overview</div>
          <h1>{d ? name : "Loading server…"}</h1>
          {d?.live && <div className="muted small">{d.live.channels} channels · {d.live.roles} roles · {d.live.boosts} boosts</div>}
        </div>
        <div className="row wrap">
          <Link className="btn" href={`/dashboard/${guildId}/analytics`}><I.analytics/> Analytics</Link>
          {can("admin") && <Link className="btn primary" href={`/dashboard/${guildId}/architect`}><I.architect/> Architect</Link>}
        </div>
      </div>
      {q.error && <div className="mb" role="status">Showing the last available data. <button className="btn sm" onClick={()=>void q.reload()}>Retry</button></div>}
      {(d?.state?.raidMode || d?.state?.lockdown) && <Card accent className="mb"><div className="row"><I.alert style={{ color: "var(--crimson)", width: 20 }} /><b>{d.state.raidMode ? "Raid mode is on" : "The server is locked down"}</b>{can("moderator") && <Link className="btn sm" href={`/dashboard/${guildId}/security`} style={{ marginLeft: "auto" }}>Review</Link>}</div></Card>}
      {can("admin") && d?.live && !d.live.botPermissions.administrator && !(d.live.botPermissions.manageRoles && d.live.botPermissions.manageChannels) && <Card className="mb"><div className="row"><Chip tone="warn">Permissions</Chip><span className="muted">Review Manage Roles and Manage Channels on MOTH’s role. Grant only what your enabled features need.</span></div></Card>}

      {important.length>0 && <details className="setup-review mb">
        <summary>{important.length} setup recommendation{important.length===1?"":"s"} · {important[0].title}{important.length>1?" …":""}</summary>
        {important.map(r=><div key={r.key} className="review-line">
          <Chip tone={r.severity==="high"?"crim":"warn"}>{r.severity}</Chip>
          <div><b>{r.title}</b><div className="small muted">{r.detail}</div></div>
        </div>)}
        <Link className="btn sm" href={`/dashboard/${guildId}/setup`}>Review setup</Link>
      </details>}

      {!d ? <div className="grid g4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} h={110} />)}</div> : (
        <div className="grid g4">
          <Stat label="Members" value={fmtNum(d.live?.memberCount)} delta={<><span style={{ color: "var(--ok)" }}>+{fmtNum(d.week.joins)}</span> / <span style={{ color: "#ff6b85" }}>−{fmtNum(d.week.leaves)}</span> this week</>} icon={<I.members width={18} />} />
          <Stat label="Messages" value={fmtNum(d.week.messages)} delta="this week" icon={<I.analytics width={18} />} />
          <Stat label="Open tickets" value={fmtNum(d.openTickets)} delta="waiting for staff" icon={<I.tickets width={18} />} />
          <Stat label="Mod actions" value={fmtNum(d.week.cases)} delta="this week" icon={<I.moderation width={18} />} />
        </div>
      )}

      <div className="grid overview-stream mt">
        <Card title="Message activity" subtitle="Messages and active members over the last 48 hours">
          {!d ? <Skeleton h={190}/> : !hourly.length ? <Empty title="No activity yet">Activity will appear as messages arrive.</Empty> :
          <LineChart labels={hourly.map((h) => new Date(h.hour).toLocaleTimeString([], { hour: "2-digit" }))} series={[{ key: "m", label: "Messages", color: "var(--crimson)", values: hourly.map((h) => Number(h.messages)) }, { key: "a", label: "Active members", color: "#7bd6ce", values: hourly.map((h) => Number(h.activeUsers)) }]} />}
        </Card>
        <Card title="Staff activity" actions={can("moderator") && <Link className="btn sm ghost" href={`/dashboard/${guildId}/moderation`}>Cases</Link>}>
          {!d ? <Skeleton h={200} /> : !feed.length ? <Empty title="All quiet">Nothing needed attention recently.</Empty> : feed.map((f) => <div key={f.key} className="feed-item"><span className="fi">{f.icon}</span><div className="grow small" style={{ lineHeight: 1.45 }}>{f.text}<div className="faint">{timeAgo(f.at)}</div></div></div>)}
        </Card>
      </div>
    </>
  );
}
