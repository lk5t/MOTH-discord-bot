"use client";
import Link from "next/link";
import { api, timeAgo, useApi } from "@/components/hooks";
import { Button, Card, Chip, Skeleton, useConfirm, useToast } from "@/components/ui";
import { I, MothMark } from "@/components/icons";
import { avatarUrl, UserMenu, type DiscordUser } from "@/components/user-menu";

type S = { id: string; device: string; ip: string; createdAt: string; lastSeenAt: string; current: boolean };

export function AccountView({ user }: { user: DiscordUser }) {
  const toast = useToast(); const confirm = useConfirm();
  const q = useApi<{ sessions: S[] }>("/api/account/sessions");
  async function revoke(which: string, label: string) {
    if (which !== "others" && which !== "all" && !(await confirm({ title: "Sign out this device?", body: label, confirm: "Sign out" }))) return;
    if (which === "all" && !(await confirm({ title: "Sign out everywhere?", danger: true, confirm: "Sign out everywhere", body: "Every device, including this one, is signed out. You'll need to log in with Discord again." }))) return;
    try {
      const r = await api<{ signedOut: number }>("/api/account/sessions", { body: { which } });
      if (which === "all") { window.location.href = "/"; return; }
      toast(`Signed out ${r.signedOut} device${r.signedOut === 1 ? "" : "s"}`); void q.reload();
    } catch (e) { toast((e as Error).message, true); }
  }
  const others = (q.data?.sessions ?? []).filter((s) => !s.current).length;
  return (
    <main className="plain-page">
      <header className="topbar plain-top">
        <Link href="/dashboard" className="brand" style={{ padding: 0 }}><span className="brand-mark"><MothMark /></span>MOTH</Link>
        <UserMenu user={user} compact />
      </header>
      <div className="content" style={{ maxWidth: 820, margin: "0 auto" }}>
        <Link href="/dashboard" className="small faint" style={{ display: "inline-flex", gap: 6, alignItems: "center", marginBottom: 14 }}>← Your servers</Link>
        <div className="row" style={{ gap: 16, marginBottom: 24 }}>
          <img src={avatarUrl(user, 128)} alt="" className="avatar" style={{ width: 72, height: 72 }} />
          <div><h1 style={{ margin: 0 }}>{user.globalName ?? user.username}</h1><div className="muted">@{user.username} · signed in with Discord</div></div>
        </div>

        <Card title="Where you're signed in" subtitle="Each browser or phone you've logged in from. You're signed out automatically after 3 days without using the dashboard."
          actions={others > 0 && <Button size="sm" onClick={() => revoke("others", "")}>Sign out other devices</Button>}>
          {!q.data ? <Skeleton h={120} /> : q.data.sessions.map((s) => (
            <div key={s.id} className="list-item">
              <span style={{ fontSize: 22 }}>{/iPhone|Android/.test(s.device) ? "📱" : "💻"}</span>
              <div className="grow"><b>{s.device}</b> {s.current && <Chip tone="ok">this device</Chip>}<div className="small faint">IP {s.ip} · signed in {timeAgo(s.createdAt)} · active {timeAgo(s.lastSeenAt)}</div></div>
              {!s.current && <Button size="sm" variant="ghost" onClick={() => revoke(s.id, s.device)}>Sign out</Button>}
            </div>
          ))}
        </Card>

        <div className="grid g2 mt">
          <Card title="🔐 How your account is protected">
            <ul className="small muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
              <li>You log in with Discord — MOTH never sees your password.</li>
              <li>MOTH DMs you if your account signs in from a new device.</li>
              <li>You only see servers where you have <b>Manage Server</b> (or a dashboard role the owner gave you).</li>
              <li>Risky changes (deletions, bans, removing verification) always ask you to confirm.</li>
              <li>Every change is recorded in each server&apos;s history and most can be undone.</li>
            </ul>
          </Card>
          <Card title="What MOTH can see">
            <ul className="small muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
              <li>Your Discord username and profile picture.</li>
              <li>The list of servers you&apos;re in (to show which ones you can manage).</li>
              <li>Nothing else — not your DMs, email or password.</li>
            </ul>
            <a className="btn sm mt" href="https://discord.com/channels/@me" target="_blank" rel="noreferrer" style={{ display: "inline-flex", gap: 6 }}><I.external /> Manage in Discord → Settings → Authorized Apps</a>
          </Card>
        </div>

        <Card className="mt" title="Sign out everywhere" subtitle="Lost a device or think someone else got in? This signs out every session at once.">
          <Button variant="danger" onClick={() => revoke("all", "")} icon={<I.logout />}>Sign out everywhere</Button>
        </Card>
      </div>
    </main>
  );
}
