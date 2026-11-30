"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { I, MothMark } from "@/components/icons";
import { GuildProvider, type Level } from "@/components/guild";
import { useApi, useLive } from "@/components/hooks";
import { AREAS, areaOf } from "@/components/areas";
import { CommandPalette } from "@/components/palette";

type Nav = { key: string; label: string };
type User = { id: string; username: string; globalName: string | null; avatar: string | null };

const iconOf = (k: string) => I[k as keyof typeof I] ?? I.overview;

export function Shell({ guild, user, level, nav, children }: { guild: { id: string; name: string; icon: string | null }; user: User; level: Level; nav: Nav[]; children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [palette, setPalette] = useState(false);
  const [switcher, setSwitcher] = useState(false);
  const [live, setLive] = useState(false);
  const guildsQ = useApi<{ guilds: { id: string; name: string; icon: string | null; inGuild: boolean; level: string }[] }>("/api/me");
  // The dashboard takes on the server's brand colour.
  const themeQ = useApi<{ config: { general: { accentColor: string } } }>(`/api/guilds/${guild.id}/config`);
  const accent = themeQ.data?.config.general.accentColor;
  const accentStyle = accent && /^#[0-9a-f]{6}$/i.test(accent) ? ({ ["--crimson" as string]: accent, ["--crimson-2" as string]: accent, ["--crimson-dim" as string]: `${accent}24`, ["--crimson-glow" as string]: `${accent}59` } as React.CSSProperties) : undefined;

  const page = path.split("/")[3] || "overview";
  const area = areaOf(page);
  const allowed = useMemo(() => new Set(nav.map((n) => n.key)), [nav]);
  const areas = AREAS.map((a) => ({ ...a, pages: a.pages.filter((p) => allowed.has(p.key)) })).filter((a) => a.pages.length);
  const current = areas.find((a) => a.key === area.key);
  // Tabs show the visible pages (plus a hidden one while you're on it).
  const tabs = current?.pages.filter((p) => !p.hidden || p.key === page) ?? [];
  const href = (p: string) => `/dashboard/${guild.id}/${p === "overview" ? "" : p}`;

  useLive(guild.id, "*", (e) => { if (e.type !== "analytics.tick") { setLive(true); setTimeout(() => setLive(false), 2000); } });
  useEffect(() => { setSwitcher(false); }, [path]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((v) => !v); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const closePalette = useCallback(() => setPalette(false), []);
  const others = (guildsQ.data?.guilds ?? []).filter((g) => g.inGuild && g.id !== guild.id && g.level !== "none");
  const icon = (g: { id: string; icon: string | null; name: string }) => g.icon ? <img className="srv-icon" src={`https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=64`} alt="" /> : <span className="srv-icon">{g.name.slice(0, 1)}</span>;

  return (
    <GuildProvider guildId={guild.id} level={level}>
      <div className="shell" style={accentStyle}>
        <aside className="sidebar">
          <Link href="/dashboard" className="brand"><span className="brand-mark"><MothMark /></span>MOTH</Link>
          <div className="srv-switch">
            <button type="button" className="srv-current" onClick={() => setSwitcher(!switcher)} aria-expanded={switcher}>
              {icon(guild)}<span className="grow ellipsis">{guild.name}</span><I.arrowDown />
            </button>
            {switcher && <div className="dropdown">
              {others.map((g) => <button type="button" key={g.id} className="opt" onClick={() => router.push(`/dashboard/${g.id}/${page === "overview" ? "" : page}`)}>{icon(g)}<span className="ellipsis">{g.name}</span></button>)}
              <Link className="opt" href="/dashboard"><I.plus /> All servers / add MOTH</Link>
            </div>}
          </div>
          <button type="button" className="search-btn" onClick={() => setPalette(true)}><I.search /><span className="grow">Search</span><span className="kbd">⌘K</span></button>
          <nav className="areas">
            {areas.map((a) => { const Icon = iconOf(a.icon); return (
              <Link key={a.key} href={href((a.pages.find((p) => !p.hidden) ?? a.pages[0]).key)} className={`area ${a.key === area.key ? "active" : ""}`}>
                <Icon /><span><b>{a.label}</b><small>{a.blurb}</small></span>
              </Link>
            ); })}
          </nav>
          <div className="sidebar-foot">
            <img className="avatar" src={user.avatar ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64` : `https://cdn.discordapp.com/embed/avatars/0.png`} alt="" />
            <div className="grow"><div className="ellipsis" style={{ fontWeight: 500, fontSize: 13 }}>{user.globalName ?? user.username}</div><div className="small faint">{level}</div></div>
            <form action="/api/auth/logout" method="post"><button className="btn ghost sm" title="Sign out" aria-label="Sign out"><I.logout /></button></form>
          </div>
        </aside>

        <div className="main">
          <header className="topbar">
            <div className="topbar-title">
              <Link href="/dashboard" className="brand-mark mobile-only" aria-label="All servers"><MothMark /></Link>
              <span className="topbar-area">{current?.label ?? "Home"}</span>
              {tabs.length > 1 && <nav className="subnav">
                {tabs.map((p) => <Link key={p.key} href={href(p.key)} className={p.key === page ? "on" : ""}>{p.label}</Link>)}
              </nav>}
            </div>
            <div className="row">
              <span className={`live ${live ? "pulse-once" : ""}`} title="Changes sync live with Discord"><span className="dot ok" /> <span className="desktop-only">Live</span></span>
              <button type="button" className="btn ghost sm mobile-only" onClick={() => setPalette(true)} aria-label="Search"><I.search /></button>
            </div>
          </header>
          <div className="content" key={path}>{children}</div>
        </div>

        <nav className="bottom-nav">
          {areas.map((a) => { const Icon = iconOf(a.icon); return <Link key={a.key} href={href((a.pages.find((p) => !p.hidden) ?? a.pages[0]).key)} className={a.key === area.key ? "on" : ""}><Icon /><span>{a.label}</span></Link>; })}
        </nav>
        <CommandPalette guildId={guild.id} allowed={allowed} open={palette} onClose={closePalette} />
      </div>
    </GuildProvider>
  );
}
