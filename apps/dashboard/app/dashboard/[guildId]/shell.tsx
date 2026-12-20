"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { I, MothMark } from "@/components/icons";
import { GuildProvider, type Level } from "@/components/guild";
import { useApi, useLive } from "@/components/hooks";
import { AREAS, areaOf } from "@/components/areas";
import { CommandPalette } from "@/components/palette";
import { UserMenu } from "@/components/user-menu";

type Nav = { key: string; label: string };
type User = { id: string; username: string; globalName: string | null; avatar: string | null };

const iconOf = (k: string) => I[k as keyof typeof I] ?? I.overview;

export function Shell({ guild, user, level, nav, children }: { guild: { id: string; name: string; icon: string | null }; user: User; level: Level; nav: Nav[]; children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [palette, setPalette] = useState(false);
  const [switcher, setSwitcher] = useState(false);
  const [sync,setSync]=useState<"Connecting"|"Live"|"Reconnecting"|"Offline">("Connecting");
  const [live, setLive] = useState(false);
  const guildsQ = useApi<{ guilds: { id: string; name: string; icon: string | null; inGuild: boolean; level: string }[] }>("/api/me");
  // Keep dashboard contrast independent of user-selected Discord embed colours.
  const page = path.split("/")[3] || "overview";
  const area = areaOf(page);
  const allowed = useMemo(() => new Set(nav.map((n) => n.key)), [nav]);
  const areas = AREAS.map((a) => ({ ...a, pages: a.pages.filter((p) => allowed.has(p.key)) })).filter((a) => a.pages.length);
  const current = areas.find((a) => a.key === area.key);
  const tabs = current?.pages ?? [];
  const selected = tabs.find(p=>p.key===page);
  const href = (p: string) => `/dashboard/${guild.id}/${p === "overview" ? "" : p}`;

  useLive(guild.id, "*", (e) => { if (e.type !== "analytics.tick") { setLive(true); setTimeout(() => setLive(false), 2000); } },setSync);
  useEffect(() => {
    setSwitcher(false);
    const item=document.querySelector<HTMLElement>(".areas [aria-current]");
    item?.scrollIntoView({block:"nearest"});
    const active = document.querySelector<HTMLElement>(".subnav [aria-current]");
    if (active?.parentElement) active.parentElement.scrollLeft = active.offsetLeft - 12;
  }, [path]);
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
      <div className="shell">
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
          <button type="button" className="search-btn" onClick={() => setPalette(true)}><I.search /><span className="grow">Search</span><span className="kbd">Ctrl K</span></button>
          <nav className="areas" aria-label="Dashboard">
            {areas.map(a=><section className="nav-group" key={a.key} aria-label={a.label}>
              <h2>{a.label}</h2>
              {a.pages.map(p=>{
                const Icon=iconOf(p.key==="pull"?"download":p.key);
                return <Link key={p.key} href={href(p.key)} aria-current={p.key===page?"page":undefined}
                  className={`area ${p.key===page?"active":""}`}><Icon/>{p.label}</Link>;
              })}
            </section>)}
          </nav>
          <div className="sidebar-foot"><div className="grow" style={{ minWidth: 0 }}><UserMenu user={user} level={level} /></div></div>
        </aside>

        <div className="main">
          <header className="topbar">
            <div className="topbar-title">
              <Link href="/dashboard" className="brand-mark mobile-only" aria-label="All servers"><MothMark /></Link>
              <span className="topbar-area">{current?.label} <span aria-hidden="true">/</span> <strong>{selected?.label}</strong></span>
              <select className="page-picker" aria-label={`Page in ${area.label}`} value={page} onChange={e=>router.push(href(e.target.value))}>
                {tabs.map(p=><option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
              {tabs.length > 1 && <nav className="subnav" aria-label="Pages in this section">
                {tabs.map((p) => <Link key={p.key} href={href(p.key)} aria-current={p.key===page?"page":undefined} className={p.key === page ? "on" : ""}>{p.label}</Link>)}
              </nav>}
            </div>
            <div className="row">
              <span className={`live ${live ? "pulse-once" : ""}`} role="status" title={sync==="Live"?"Connected to dashboard updates":"Dashboard updates are paused"}><span className={`dot ${sync==="Live"?"ok":"warn"}`} /> <span className="desktop-only">{sync}</span></span>
              <button type="button" className="btn ghost sm mobile-only" onClick={() => setPalette(true)} aria-label="Search"><I.search /></button>
              <span className="mobile-only"><UserMenu user={user} compact /></span>
            </div>
          </header>
          <div className="content" key={path}>{children}</div>
        </div>

        <nav className="bottom-nav" aria-label="Dashboard sections">
          {areas.map((a) => { const Icon = iconOf(a.icon); return <Link key={a.key} href={href(a.pages[0].key)} aria-current={a.key===area.key?"true":undefined} className={a.key === area.key ? "on" : ""}><Icon /><span>{a.label}</span></Link>; })}
        </nav>
        <CommandPalette guildId={guild.id} allowed={allowed} open={palette} onClose={closePalette} />
      </div>
    </GuildProvider>
  );
}
