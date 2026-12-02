"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { FEATURES, setupRecommendations } from "@moth/core/shared";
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

const greeting = () => { const h = new Date().getHours(); return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };
const CASE_ICON: Record<string, string> = { ban: "🔨", kick: "👢", timeout: "⏱️", warn: "⚠️", automod: "🧹", unban: "♻️", note: "📝", untimeout: "⏱️", softban: "🔨" };

export function OverviewView() {
  const { guildId, can } = useGuild();
  const q = useApi<Overview>(`/api/guilds/${guildId}/overview`, { refreshMs: 60_000 });
  const auto = useApi<{ last: Report | null }>(can("admin") ? `/api/guilds/${guildId}/autopilot` : null, { refreshMs: 120_000 });
  useLive(guildId, ["analytics.tick", "member.joined", "member.left", "case.created", "security.event", "ticket.updated"], () => void q.reload());
  const cfg = useGuildConfig();
  const d = q.data;
  const recs = useMemo(() => (cfg.config && can("admin") ? setupRecommendations(cfg.config) : []), [cfg.config, can]);
  const score = Math.max(0, 100 - recs.reduce((n, r) => n + (r.severity === "high" ? 20 : r.severity === "medium" ? 10 : 3), 0));
  const important = recs.filter((r) => r.severity !== "low");
  const featuresOn = cfg.config ? FEATURES.filter((f) => f.isOn(cfg.config!)).length : 0;
  const hourly = d?.hourly ?? [];
  const name = d?.live?.name ?? "your server";
  const scoreColor = score >= 85 ? "var(--ok)" : score >= 60 ? "var(--warn)" : "var(--crimson)";

  // One feed for everything that happened.
  const feed = [
    ...(d?.recentCases ?? []).map((c) => ({ key: `c${c.id}`, icon: CASE_ICON[c.type] ?? "🛡️", text: <><b>{c.targetTag ?? c.targetId}</b> {c.type === "automod" ? "was stopped by auto-mod" : `— ${c.type}`}{c.reason ? <span className="faint"> · {c.reason}</span> : null}</>, at: c.createdAt })),
    ...(d?.recentSecurity ?? []).map((e) => ({ key: `s${e.id}`, icon: ["high", "critical"].includes(e.severity) ? "🚨" : "🔐", text: <>{e.summary}</>, at: e.createdAt })),
    ...(auto.data?.last?.actions.length ? [{ key: "auto", icon: "🤖", text: <>Autopilot: {auto.data.last.actions.join(" · ")}</>, at: auto.data.last.at }] : []),
  ].sort((a, b) => +new Date(b.at) - +new Date(a.at)).slice(0, 8);

  const tiles = [
    can("admin") && { href: "features", icon: "🧩", title: "Features", sub: `${featuresOn} on — switch more` },
    can("admin") && { href: "architect", icon: "✨", title: "Redesign with AI", sub: "Describe it, MOTH builds it" },
    can("admin") && { href: "bot", icon: "🎮", title: "Follow a game", sub: "Patch notes in a channel" },
    can("moderator") && { href: "moderation", icon: "🛡️", title: "Moderation", sub: `${fmtNum(d?.week.cases ?? 0)} actions this week` },
    can("moderator") && { href: "tickets", icon: "🎫", title: "Tickets", sub: `${fmtNum(d?.openTickets ?? 0)} open` },
    can("viewer") && { href: "analytics", icon: "📈", title: "Analytics", sub: "Growth and activity" },
  ].filter(Boolean) as { href: string; icon: string; title: string; sub: string }[];

  return (
    <>
      <div className="hello">
        <span className="srv-icon">{name.slice(0, 1).toUpperCase()}</span>
        <div className="grow">
          <div className="faint small">{greeting()}</div>
          <h1>{name}</h1>
        </div>
        {d?.live && <div className="row wrap"><Chip>👥 {fmtNum(d.live.memberCount)}</Chip><Chip>💎 {d.live.boosts} boosts</Chip></div>}
      </div>

      {can("admin") && cfg.config && <GettingStarted guildId={guildId} c={cfg.config} />}
      {(d?.state?.raidMode || d?.state?.lockdown) && <Card accent className="mb"><div className="row"><I.alert style={{ color: "var(--crimson)", width: 20 }} /><b>{d.state.raidMode ? "Raid mode is on" : "The server is locked down"}</b><Link className="btn sm" href={`/dashboard/${guildId}/security`} style={{ marginLeft: "auto" }}>Review</Link></div></Card>}
      {d?.live && !d.live.botPermissions.administrator && !(d.live.botPermissions.manageRoles && d.live.botPermissions.manageChannels) && <Card className="mb"><div className="row"><Chip tone="warn">Permissions</Chip><span className="muted">MOTH is missing Manage Roles / Manage Channels — re-invite it with Administrator.</span></div></Card>}

      {can("admin") && cfg.config && <Card accent className="mb">
        <div className="health">
          <div className="score-ring" style={{ ["--p" as string]: score, background: `conic-gradient(${scoreColor} calc(var(--p) * 1%), var(--bg-3) 0)` }}><span>{score}</span></div>
          <div>
            <h2>{important.length ? `${important.length} thing${important.length > 1 ? "s" : ""} would make ${name} safer` : "Everything important is set up ✨"}</h2>
            <div className="row wrap mt" style={{ marginTop: 10 }}>{important.length ? important.map((r) => <Chip key={r.key} tone={r.severity === "high" ? "crim" : "warn"}>{r.title}</Chip>) : <span className="muted small">Autopilot keeps the layout organised and repairs anything that breaks.</span>}</div>
          </div>
          {important.length > 0 ? <Link className="btn primary" href={`/dashboard/${guildId}/setup`}><I.setup /> Fix in one click</Link> : <Link className="btn" href={`/dashboard/${guildId}/features`}><I.features /> Explore features</Link>}
        </div>
      </Card>}

      {!d ? <div className="grid g4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} h={110} />)}</div> : (
        <div className="grid g4">
          <Stat label="Members" value={fmtNum(d.live?.memberCount)} delta={<><span style={{ color: "var(--ok)" }}>+{fmtNum(d.week.joins)}</span> / <span style={{ color: "#ff6b85" }}>−{fmtNum(d.week.leaves)}</span> this week</>} icon={<I.members width={18} />} />
          <Stat label="Messages a day" value={fmtNum(Math.round(Number(d.week.messages) / 7))} delta={`${fmtNum(d.week.messages)} this week`} icon={<I.analytics width={18} />} />
          <Stat label="Open tickets" value={fmtNum(d.openTickets)} delta="waiting for staff" icon={<I.tickets width={18} />} />
          <Stat label="Mod actions" value={fmtNum(d.week.cases)} delta="this week" icon={<I.moderation width={18} />} />
        </div>
      )}

      {tiles.length > 0 && <div className="tiles mt">{tiles.map((t) => <Link key={t.href} href={`/dashboard/${guildId}/${t.href}`} className="tile"><span className="ti">{t.icon}</span><span className="grow"><b>{t.title}</b><small>{t.sub}</small></span></Link>)}</div>}

      <div className="grid g3 mt">
        <Card className="span2" title="Activity" subtitle="Messages and active members over the last 48 hours">
          <LineChart labels={hourly.map((h) => new Date(h.hour).toLocaleTimeString([], { hour: "2-digit" }))} series={[{ key: "m", label: "Messages", color: "var(--crimson)", values: hourly.map((h) => Number(h.messages)) }, { key: "a", label: "Active members", color: "#71717a", values: hourly.map((h) => Number(h.activeUsers)) }]} />
        </Card>
        <Card title="What's been happening" actions={can("moderator") && <Link className="btn sm ghost" href={`/dashboard/${guildId}/moderation`}>All</Link>}>
          {!d ? <Skeleton h={200} /> : !feed.length ? <Empty title="All quiet">Nothing needed attention recently.</Empty> : feed.map((f) => <div key={f.key} className="feed-item"><span className="fi">{f.icon}</span><div className="grow small" style={{ lineHeight: 1.45 }}>{f.text}<div className="faint">{timeAgo(f.at)}</div></div></div>)}
        </Card>
      </div>
    </>
  );
}

/** First steps for a new server — ticks itself off as things get done; can be hidden. */
function GettingStarted({ guildId, c }: { guildId: string; c: NonNullable<ReturnType<typeof useGuildConfig>["config"]> }) {
  const key = `moth:start:${guildId}`;
  const [hidden, setHidden] = useState(true);
  useEffect(() => { try { setHidden(localStorage.getItem(key) === "1"); } catch { setHidden(false); } }, [key]);
  const items = [
    { done: c.verification.enabled, title: "Verification is protecting your server", sub: "New members only see #verify until they verify — already on.", href: "security" },
    { done: c.tickets.enabled || c.welcome.enabled, title: "Build your server with the AI Architect", sub: "Answer a few questions and MOTH sets up channels, roles and tickets.", href: "architect" },
    { done: c.general.accentColor.toUpperCase() !== "#DC143C", title: "Pick your brand colour", sub: "Every message and panel MOTH sends will match it.", href: "settings" },
    { done: FEATURES.filter((f) => f.isOn(c)).length > 25, title: "Look through the features", sub: "Most are on already — switch off anything you don't want.", href: "features" },
    { done: false, title: "Get your members backed up", sub: "Post a “Back me up” button so you can bring members back if anything happens.", href: "pull" },
  ];
  const left = items.filter((i) => !i.done).length;
  if (hidden || !left) return null;
  return <Card className="mb" title="Getting started" subtitle={`${items.length - left} of ${items.length} done — each takes about a minute.`} actions={<button type="button" className="small faint" style={{ background: "none", border: 0, cursor: "pointer", color: "var(--text-3)" }} onClick={() => { try { localStorage.setItem(key, "1"); } catch { /* private mode */ } setHidden(true); }}>Hide</button>}>
    <div className="stack" style={{ gap: 6 }}>{items.map((i) => (
      <Link key={i.title} href={`/dashboard/${guildId}/${i.href}`} className="list-item" style={{ textDecoration: "none", color: "inherit", opacity: i.done ? 0.6 : 1 }}>
        <span style={{ width: 22, height: 22, borderRadius: "50%", display: "grid", placeItems: "center", flex: "none", background: i.done ? "var(--ok)" : "var(--bg-3)", color: "#fff", fontSize: 12 }}>{i.done ? "✓" : ""}</span>
        <div className="grow"><b style={{ textDecoration: i.done ? "line-through" : undefined }}>{i.title}</b><div className="small faint">{i.sub}</div></div>
        {!i.done && <span className="small" style={{ color: "var(--crimson)" }}>Start →</span>}
      </Link>))}
    </div>
  </Card>;
}
