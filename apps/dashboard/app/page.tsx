import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { MothMark } from "@/components/icons";

export const dynamic = "force-dynamic";

const STEPS = [
  ["1", "Log in with Discord", "One click — no new account or password. MOTH only sees your name, picture and server list."],
  ["2", "Add MOTH to your server", "Pick the server from your list and press Add. That's it."],
  ["3", "Answer a few questions", "Tell MOTH what your server is for. It builds the channels, roles, tickets and protection for you."],
];
const FEATURES = [
  ["🏗️", "Builds your server for you", "Answer a few questions and get a complete, organised server — channels, roles, rules, tickets and welcome messages."],
  ["🛡️", "Keeps raiders out", "Verification, scam-link removal, raid and nuke protection — on from the start, no setup."],
  ["🎫", "Support that answers itself", "Tickets with an AI helper that replies while your staff are away and learns from every solved ticket."],
  ["🛟", "Never lose your members", "Members are backed up when they verify, so you can bring them back if anything happens to your server."],
  ["⚡", "30+ automations", "Ghost-ping catcher, link previews, auto-slowmode, weekly reports and more — each one a single switch."],
  ["🎨", "Looks like your brand", "Pick one colour and every message, panel and card MOTH sends matches it."],
];
const ERRORS: Record<string, string> = {
  state: "Your login link expired. Please try again.",
  oauth: "Discord didn't finish the login. Please try again.",
  slow: "Too many login attempts — wait a minute and try again.",
};

export default async function Home({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const session = await getSession().catch(() => null);
  const { error, next } = await searchParams;
  if (session) redirect(next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
  const login = `/api/auth/login${next && next.startsWith("/") && !next.startsWith("//") ? `?next=${encodeURIComponent(next)}` : ""}`;
  return (
    <main className="landing">
      <nav className="land-nav">
        <span className="brand" style={{ padding: 0 }}><span className="brand-mark"><MothMark /></span>MOTH</span>
        <a className="btn sm" href={login}>Log in</a>
      </nav>
      <div className="hero">
        <div className="row" style={{ justifyContent: "center", marginBottom: 24 }}>
          <span className="brand-mark" style={{ width: 60, height: 60, borderRadius: 18 }}><MothMark size={36} /></span>
        </div>
        <h1>Your Discord server,<br /><em>set up and protected</em> for you.</h1>
        <p>MOTH builds your server, keeps it safe and runs the busywork — so you can focus on your community.</p>
        {error && <div className="chip crim" style={{ marginBottom: 18 }}>{ERRORS[error] ?? "Login didn't work. Please try again."}</div>}
        <div className="row" style={{ justifyContent: "center" }}>
          <a className="btn primary discord-btn" href={login}>
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.4 18.4 0 0 0-5.6 0L8.6 3a19.7 19.7 0 0 0-4.9 1.4C.6 9 0 13.6.3 18.1a19.9 19.9 0 0 0 6 3l1.3-2.1a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.1 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.8 19.8 0 0 0 6-3c.5-5.2-.8-9.7-3.7-13.7ZM8.5 15.3c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4Zm7 0c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4Z" /></svg>
            Log in with Discord
          </a>
        </div>
        <div className="small faint" style={{ marginTop: 12 }}>Free · nothing to install · MOTH never sees your password</div>

        <div className="steps">{STEPS.map(([n, t, d]) => <div key={n} className="step"><span className="step-n">{n}</span><div><b>{t}</b><div className="small muted">{d}</div></div></div>)}</div>

        <div className="features">
          {FEATURES.map(([i, t, d]) => <div key={t} className="card flat"><div style={{ fontSize: 26, marginBottom: 8 }}>{i}</div><h3 style={{ marginBottom: 6 }}>{t}</h3><div className="muted small">{d}</div></div>)}
        </div>
        <div className="small faint" style={{ marginTop: 40 }}>Every change MOTH makes is previewed first and can be undone.</div>
      </div>
    </main>
  );
}
