"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useApi } from "@/components/hooks";
import { Button, Chip, Empty, Input, Skeleton } from "@/components/ui";
import { I, MothMark } from "@/components/icons";
import { UserMenu, type DiscordUser } from "@/components/user-menu";

type G = { id: string; name: string; icon: string | null; inGuild: boolean; level: string; canInvite: boolean; inviteUrl: string | null; memberCount: number | null };
const LEVEL: Record<string, string> = { owner: "Owner", admin: "Admin", moderator: "Moderator", viewer: "Viewer" };

export function ServerPicker({ user }: { user: DiscordUser }) {
  const [refresh, setRefresh] = useState(0);
  const { data, loading, error } = useApi<{ guilds: G[]; platformOwner: boolean }>(`/api/me${refresh ? `?refresh=1&n=${refresh}` : ""}`);
  const [q, setQ] = useState("");
  // Came back from adding MOTH in another tab? Refresh the list.
  useEffect(() => {
    let last = Date.now();
    const f = () => { if (Date.now() - last > 20_000) { last = Date.now(); setRefresh((n) => n + 1); } };
    window.addEventListener("focus", f); return () => window.removeEventListener("focus", f);
  }, []);
  const match = (g: G) => g.name.toLowerCase().includes(q.toLowerCase());
  const mine = (data?.guilds ?? []).filter((g) => g.inGuild && match(g));
  const addable = (data?.guilds ?? []).filter((g) => !g.inGuild && g.canInvite && match(g));
  const icon = (g: G) => (g.icon ? <img className="guild-icon" src={`https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=96`} alt="" /> : <div className="guild-icon">{g.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 3)}</div>);
  const hour = new Date().getHours();
  return (
    <main className="plain-page">
      <header className="topbar plain-top">
        <span className="brand" style={{ padding: 0 }}><span className="brand-mark"><MothMark /></span>MOTH</span>
        <UserMenu user={user} compact />
      </header>
      <div className="content" style={{ maxWidth: 1000, margin: "0 auto" }}>
        <div className="page-head"><div><h1>{hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}, {user.globalName ?? user.username} 👋</h1><p>Pick a server to manage, or add MOTH to one of yours.</p></div>
          <div className="row"><Input placeholder="Search your servers…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} /><Button onClick={() => setRefresh((n) => n + 1)} icon={<I.refresh />} aria-label="Refresh list" /></div></div>
        {error && <div className="chip crim mb">{error}</div>}
        {loading && !data ? <div className="grid g2">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={82} />)}</div> : <>
          {mine.length > 0 && <section className="mb">
            <div className="field-label" style={{ marginBottom: 10 }}>Your servers with MOTH</div>
            <div className="grid g2">{mine.map((g) => (
              <Link key={g.id} href={`/dashboard/${g.id}`} className="guild-card">{icon(g)}<div className="grow"><div style={{ fontWeight: 600 }}>{g.name}</div><div className="small faint">{g.memberCount ? `${g.memberCount.toLocaleString()} members` : "MOTH is running"}</div></div><Chip tone={g.level === "owner" || g.level === "admin" ? "crim" : undefined}>{LEVEL[g.level] ?? g.level}</Chip><I.arrowDown style={{ transform: "rotate(-90deg)", opacity: .5 }} /></Link>
            ))}</div>
          </section>}
          {addable.length > 0 && <section className="mb">
            <div className="field-label" style={{ marginBottom: 4 }}>Add MOTH to a server</div>
            <div className="small faint" style={{ marginBottom: 10 }}>Opens Discord to confirm. Come back here afterwards — the server shows up above.</div>
            <div className="grid g2">{addable.map((g) => (
              <a key={g.id} href={g.inviteUrl ?? "#"} target="_blank" rel="noreferrer" className="guild-card" style={{ opacity: 0.85 }}>{icon(g)}<div className="grow"><div style={{ fontWeight: 600 }}>{g.name}</div><div className="small faint">Not set up yet</div></div><span className="btn sm primary"><I.plus /> Add MOTH</span></a>
            ))}</div>
          </section>}
          {!mine.length && !addable.length && (q ? <Empty title="No servers match that search" />
            : <Empty icon={<I.overview />} title="No servers to show yet">
              You can add MOTH to servers you own or where you have the <b>Manage Server</b> permission.<br />Don&apos;t have a server? In Discord press <b>+</b> → <b>Create My Own</b>, then come back and press refresh.
            </Empty>)}
        </>}
        <div className="card flat mt small muted">💡 <b>Starting fresh?</b> Create an empty server in Discord, add MOTH, then open <b>Build → AI Architect</b>. It asks a few questions and builds everything for you.</div>
      </div>
    </main>
  );
}
