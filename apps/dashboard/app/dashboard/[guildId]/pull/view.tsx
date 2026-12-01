"use client";
import { useEffect, useMemo, useState } from "react";
import type { PullOptions } from "@moth/core/shared";
import { useGuild, useGuildConfig } from "@/components/guild";
import { api, fmtDate, fmtNum, timeAgo, useApi } from "@/components/hooks";
import { Button, Card, Chip, Empty, Field, Input, NumberInput, PageHead, Progress, SaveBar, Select, Skeleton, Stat, Tabs, Textarea, ToggleRow, useConfirm, useToast } from "@/components/ui";
import { ChannelSelect, RoleMulti } from "@/components/pickers";
import { LineChart } from "@/components/charts";
import { I } from "@/components/icons";

type Status = { id: string; running: boolean; paused: boolean; status: string; sourceGuildId: string; total: number; added: number; already: number; failed: number; revoked: number; rolesRestored: number; startedAt: string; finishedAt?: string; error?: string } | null;
type Source = { id: string; name: string; active: boolean; total: number; restorable: number; last: string | null };
type PullRow = { id: string; sourceGuildId: string; sourceName: string | null; targetGuildId: string; targetName: string | null; actorId: string | null; status: string; total: number; added: number; already: number; failed: number; revoked: number; rolesRestored: number; error: string | null; startedAt: string; finishedAt: string | null };
type Overview = { here: { total: number; active: number; week: number }; coverage: { members: number; backedUp: number; left: number; percent: number } | null; daily: { day: string; n: number }[]; canPull: boolean; sources: Source[]; status: Status; pulls: PullRow[] };
type Member = { userId: string; username: string; nickname: string | null; avatar: string | null; roleNames: string[]; revoked: boolean; createdAt: string; lastPulledAt: string | null; checkedAt: string | null };
type Preview = { willAdd: number; already: number; revoked: number; filtered: number; withRoles: number; unmatchedRoles: string[]; seconds: number; sample: string[] };
type Resolved = { guild: { id: string; name: string; iconUrl: string | null; memberCount: number | null }; botPresent: boolean; canManage: boolean; addBotUrl: string };

const DEFAULTS: PullOptions = { memberIds: [], since: null, until: null, hadRoles: [], limit: 0, restoreRoles: true, restoreNicknames: true, giveRoleIds: [], dm: true, order: "oldest", speed: "normal" };
const dur = (s: number) => s < 90 ? `${s}s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`;
const STATUS_TONE: Record<string, "ok" | "warn" | "crim" | "info" | undefined> = { done: "ok", running: "info", paused: "warn", cancelled: undefined, failed: "crim" };

export function PullView() {
  const { guildId } = useGuild();
  const [tab, setTab] = useState<"overview" | "pull" | "members" | "history">("overview");
  const q = useApi<Overview>(`/api/guilds/${guildId}/member-backup`, { refreshMs: 4_000 });
  const [preset, setPreset] = useState<string[]>([]);
  const pullSelected = (ids: string[]) => { setPreset(ids); setTab("pull"); };
  const running = q.data?.status?.running;
  return (
    <>
      <PageHead title="Member Pull" description="Members who back themselves up can be pulled into any server in one click — after a raid, a nuke, a deleted server, or when you move to a new one." />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: "overview", label: running ? "Overview · pulling…" : "Overview" }, { value: "pull", label: "Pull members" }, { value: "members", label: `Backed-up members${q.data ? ` · ${fmtNum(q.data.here.active)}` : ""}` }, { value: "history", label: "History" }]} />
      {!q.data ? <Skeleton h={320} /> : <>
        {tab === "overview" && <OverviewTab d={q.data} reload={q.reload} goPull={() => setTab("pull")} />}
        {tab === "pull" && <PullTab d={q.data} reload={q.reload} preset={preset} clearPreset={() => setPreset([])} />}
        {tab === "members" && <MembersTab sources={q.data.sources} onPull={pullSelected} />}
        {tab === "history" && <HistoryTab pulls={q.data.pulls} />}
      </>}
    </>
  );
}

// ───────── Live pull ─────────

function LivePull({ status, targetGuildId, reload, title }: { status: Status; targetGuildId?: string; reload: () => void; title?: string }) {
  const { guildId } = useGuild();
  const toast = useToast(); const confirm = useConfirm();
  if (!status) return null;
  const st = status;
  const done = st.added + st.already + st.failed + st.revoked;
  const pct = st.total ? Math.round((done / Math.max(st.total + st.already, 1)) * 100) : 0;
  async function ctl(action: "pause" | "resume" | "cancel") {
    if (action === "cancel" && !(await confirm({ title: "Stop this pull?", body: "Members already added stay. You can start again later — anyone already in the server is skipped.", danger: true, confirm: "Stop" }))) return;
    try { await api(`/api/guilds/${guildId}/member-backup/control`, { body: { action, targetGuildId } }); reload(); } catch (e) { toast((e as Error).message, true); }
  }
  const label = st.status === "running" ? "Pulling members…" : st.status === "paused" ? "Paused" : st.status === "done" ? "Finished" : st.status === "failed" ? "Stopped with an error" : "Stopped";
  return <Card accent className="mb" title={title ?? "Current pull"} actions={st.running && <>
    {st.paused ? <Button size="sm" onClick={() => ctl("resume")} icon={<I.play />}>Resume</Button> : <Button size="sm" onClick={() => ctl("pause")}>Pause</Button>}
    <Button size="sm" variant="ghost" onClick={() => ctl("cancel")}>Stop</Button></>}>
    <div className="row between small"><b>{label}</b><span className="faint">{st.running ? `${pct}%` : timeAgo(st.finishedAt ?? st.startedAt)}</span></div>
    <div className="mt"><Progress value={st.running ? pct : 100} /></div>
    <div className="row wrap mt"><Chip tone="ok">{fmtNum(st.added)} added</Chip><Chip>{fmtNum(st.already)} already there</Chip>{!!st.rolesRestored && <Chip tone="info">{fmtNum(st.rolesRestored)} got roles back</Chip>}{!!st.revoked && <Chip tone="warn">{fmtNum(st.revoked)} withdrew access</Chip>}{!!st.failed && <Chip tone="crim">{fmtNum(st.failed)} failed</Chip>}<span className="small faint">of {fmtNum(st.total + st.already)}</span></div>
    {st.error && <div className="small mt" style={{ color: "#ff6b85" }}>{st.error}</div>}
    {!!st.failed && !st.running && <div className="small faint mt">Failures are usually members already in 100 servers (Discord's limit) — they can join with an invite instead.</div>}
  </Card>;
}

// ───────── Pull by invite link — the fast path ─────────

/** Paste an invite link, press Pull. Handles adding MOTH and waits for it automatically. */
function QuickInvitePull({ d, reload }: { d: Overview; reload: () => void }) {
  const { guildId } = useGuild();
  const toast = useToast(); const confirm = useConfirm();
  const [invite, setInvite] = useState("");
  const [found, setFound] = useState<Resolved | null>(null);
  const [busy, setBusy] = useState<"look" | "pull" | null>(null);
  const restorable = d.sources.filter((s) => s.restorable > 0).sort((a, b) => b.restorable - a.restorable);
  const [source, setSource] = useState("");
  const src = restorable.find((s) => s.id === source) ?? restorable.find((s) => s.id === guildId) ?? restorable[0];
  const ready = !!found?.botPresent && found.canManage;
  const status = useApi<{ status: Status }>(ready ? `/api/guilds/${guildId}/member-backup/pull-status?target=${found!.guild.id}` : null, { refreshMs: 3_000 });
  const look = async (quiet = false) => {
    if (!invite.trim()) return;
    if (!quiet) setBusy("look");
    try { setFound(await api<Resolved>(`/api/guilds/${guildId}/member-backup/resolve-invite`, { body: { invite } })); }
    catch (e) { if (!quiet) { setFound(null); toast((e as Error).message, true); } } finally { if (!quiet) setBusy(null); }
  };
  // Waiting for MOTH to be added there — check again by itself.
  useEffect(() => {
    if (!found || found.botPresent) return;
    const t = setInterval(() => void look(true), 4000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found, invite]);
  async function pull() {
    if (!found || !src) return;
    if (!(await confirm({ title: `Pull members into ${found.guild.name}?`, confirm: `Pull ${fmtNum(src.restorable)} members`, body: <>Everyone backed up from <b>{src.name}</b> is added to <b>{found.guild.name}</b> with their old roles (where a role with the same name exists) and a welcome DM. Members already there are skipped. You can pause or stop it any time.</> }))) return;
    setBusy("pull");
    try { await api(`/api/guilds/${guildId}/member-backup/pull`, { body: { sourceGuildId: src.id, targetGuildId: found.guild.id, options: {} } }); toast("Pulling members…"); void status.reload(); reload(); }
    catch (e) { toast((e as Error).message, true); } finally { setBusy(null); }
  }
  if (!d.canPull || !restorable.length) return null;
  const st = status.data?.status;
  return <Card accent className="mb" title="⚡ Pull by invite link" subtitle="Paste an invite to any server — a new one after a raid, a backup server, or this one — and pull your members into it.">
    <div className="row wrap">
      <div className="grow" style={{ minWidth: 240 }}><Input placeholder="https://discord.gg/your-new-server" value={invite} onChange={(e) => { setInvite(e.target.value); setFound(null); }} onKeyDown={(e) => e.key === "Enter" && void look()} /></div>
      <Button onClick={() => look()} loading={busy === "look"} disabled={!invite.trim()}>Continue</Button>
    </div>
    {found && <div className="card flat mt">
      <div className="row">
        {found.guild.iconUrl ? <img src={found.guild.iconUrl} alt="" width={40} height={40} style={{ borderRadius: 10 }} /> : <span className="srv-icon">{found.guild.name.slice(0, 1)}</span>}
        <div className="grow"><b>{found.guild.name}</b><div className="small faint">{found.guild.memberCount != null ? `${fmtNum(found.guild.memberCount)} members now` : ""}</div></div>
        {found.botPresent ? <Chip tone="ok">MOTH is there</Chip> : <Chip tone="warn">Step 1 of 2</Chip>}
      </div>
      {!found.botPresent ? <div className="row wrap mt" style={{ gap: 10 }}>
        <span className="small muted grow">MOTH has to be in {found.guild.name} to add people. Add it — this page notices by itself and moves on.</span>
        <a className="btn primary sm" href={found.addBotUrl} target="_blank" rel="noreferrer">Add MOTH to {found.guild.name}</a>
        <span className="small faint row" style={{ gap: 6 }}><span className="dot ok pulse-once" /> waiting…</span>
      </div>
      : !found.canManage ? <div className="small mt" style={{ color: "#f59e0b" }}>You need Manage Server in {found.guild.name} to pull members into it.</div>
      : st?.running ? <div className="mt"><LivePull status={st} targetGuildId={found.guild.id} reload={() => void status.reload()} title={`Pulling into ${found.guild.name}`} /></div>
      : <div className="row wrap mt" style={{ gap: 10 }}>
        <span className="small muted">Bring members backed up from</span>
        {restorable.length > 1 ? <select className="select" style={{ width: "auto" }} value={src?.id ?? ""} onChange={(e) => setSource(e.target.value)}>{restorable.map((x) => <option key={x.id} value={x.id}>{x.name}{!x.active ? " (gone)" : ""} — {fmtNum(x.restorable)}</option>)}</select> : <b className="small">{src?.name}</b>}
        <span className="grow" />
        <Button variant="primary" onClick={pull} loading={busy === "pull"} icon={<I.download />}>Pull {fmtNum(src?.restorable ?? 0)} members</Button>
        {st && !st.running && <div className="small faint" style={{ width: "100%" }}>Last pull here {timeAgo(st.finishedAt ?? st.startedAt)}: {fmtNum(st.added)} added, {fmtNum(st.already)} already there.</div>}
      </div>}
    </div>}
    <div className="small faint mt">Need filters (only certain roles, a date range, picked members)? Use the Pull members tab.</div>
  </Card>;
}

// ───────── Overview ─────────

function OverviewTab({ d, reload, goPull }: { d: Overview; reload: () => void; goPull: () => void }) {
  const { guildId, level } = useGuild();
  const cfg = useGuildConfig();
  const toast = useToast(); const confirm = useConfirm();
  const [panelChannel, setPanelChannel] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const oauth = cfg.config?.verification.enabled && cfg.config.verification.mode === "oauth";
  const mb = cfg.config?.memberBackup;
  const withdrawn = d.here.total - d.here.active;
  const days = useMemo(() => { const out: { day: string; n: number }[] = []; for (let i = 29; i >= 0; i--) { const k = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10); out.push({ day: k, n: Number(d.daily.find((x) => x.day === k)?.n ?? 0) }); } return out; }, [d.daily]);
  async function run(name: string, path: string, body: unknown, ok: (r: never) => string) {
    setBusy(name);
    try { const r = await api<never>(`/api/guilds/${guildId}/member-backup/${path}`, { body }); toast(ok(r)); reload(); } catch (e) { toast((e as Error).message, true); } finally { setBusy(null); }
  }
  return <>
    {d.status?.running && <LivePull status={d.status} reload={reload} />}
    <QuickInvitePull d={d} reload={reload} />
    <div className="grid g4">
      <Stat label="Backed up" value={fmtNum(d.here.active)} delta={`+${fmtNum(d.here.week)} this week`} icon={<I.download width={18} />} />
      <Stat label="Coverage" value={d.coverage ? `${d.coverage.percent}%` : "—"} delta={d.coverage ? `${fmtNum(d.coverage.backedUp)} of ${fmtNum(d.coverage.members)} members` : "of current members"} />
      <Stat label="Left but restorable" value={fmtNum(d.coverage?.left ?? 0)} delta="can be pulled back in" />
      <Stat label="Withdrew access" value={fmtNum(withdrawn)} delta="can't be pulled" />
    </div>

    <div className="grid g3 mt">
      <Card className="span2" title="New backups" subtitle="Last 30 days">
        <LineChart labels={days.map((x) => x.day.slice(5))} series={[{ key: "n", label: "Backed up", color: "var(--crimson)", values: days.map((x) => x.n) }]} height={180} />
      </Card>
      <Card title="Pull members now" subtitle="Bring backed-up members into this server or any other.">
        <div className="stack">
          {d.sources.slice(0, 3).map((s) => <div key={s.id} className="row small"><span className="grow ellipsis"><b>{s.name}</b> {s.id === guildId ? <Chip tone="info">here</Chip> : !s.active ? <Chip tone="crim">gone</Chip> : null}</span><span className="faint">{fmtNum(s.restorable)}</span></div>)}
          {!d.sources.length && <span className="small faint">No backed-up members yet.</span>}
          <Button variant="primary" onClick={goPull} disabled={!d.canPull || !d.sources.length}><I.download /> Start a pull</Button>
          {!d.canPull && <span className="small faint">Only the server owner can pull members.</span>}
        </div>
      </Card>
    </div>

    <div className="grid g2 mt">
      <Card title="Get more members backed up" subtitle="The more people are backed up, the more you can bring back.">
        <div className="stack">
          <div className="row" style={{ gap: 10 }}>{oauth ? <Chip tone="ok">✓ Verify with Discord is on</Chip> : <Chip tone="warn">Verification isn't backing people up</Chip>}<span className="small muted grow">{oauth ? "Every new member who verifies is backed up automatically." : "Switch verification to “Verify with Discord” (Security → Verification) so every new member is backed up."}</span></div>
          <div className="field-label">Post a “🛡️ Back me up” button for existing members</div>
          <div className="row wrap"><div className="grow" style={{ minWidth: 200 }}><ChannelSelect value={panelChannel} onChange={setPanelChannel} placeholder="Pick a channel (e.g. #announcements)" /></div>
            <Button loading={busy === "panel"} disabled={!panelChannel} onClick={() => run("panel", "panel", { channelId: panelChannel }, () => "Posted — members can back themselves up now")}>Post button</Button></div>
          <div className="small faint">Members press it, sign in with Discord and approve “Join servers for you”. Works even if verification is off.</div>
        </div>
      </Card>
      <Card title="Keep backups healthy">
        <div className="stack">
          <div className="row wrap"><Button loading={busy === "check"} onClick={() => run("check", "check", {}, (r: { checked: number; ok: number; revoked: number }) => r.checked ? `Checked ${r.checked}: ${r.ok} fine, ${r.revoked} withdrew access` : "Everything is fresh ✓")} icon={<I.refresh />}>Check backups now</Button>
            <Button variant="ghost" loading={busy === "roles"} onClick={() => run("roles", "sync-roles", {}, (r: { updated: number }) => `Updated roles & nicknames for ${r.updated} members`)}>Update saved roles</Button></div>
          {mb && <>
            <ToggleRow title="Refresh backups daily" description="Keeps every backup usable and spots members who withdrew access." checked={mb.keepFresh} onChange={(v) => cfg.update("memberBackup", { keepFresh: v })} />
            <ToggleRow title="Remember roles & nicknames" description="So members get their old roles back when pulled into a rebuilt server (matched by role name — never staff roles)." checked={mb.trackRoles} onChange={(v) => cfg.update("memberBackup", { trackRoles: v })} />
            <ToggleRow title="“Back me up” button" description="Let members back themselves up from the panel even when verification isn't Verify with Discord." checked={mb.selfBackup} onChange={(v) => cfg.update("memberBackup", { selfBackup: v })} />
          </>}
          {level === "owner" && d.here.total > 0 && <div><Button size="sm" variant="ghost" icon={<I.trash />} onClick={async () => { if (await confirm({ title: "Delete every member backup for this server?", danger: true, confirm: "Delete", typeToConfirm: "delete", body: "You won't be able to pull these members anywhere afterwards." })) { await api(`/api/guilds/${guildId}/member-backup`, { method: "DELETE" }); reload(); } }}>Delete all backups</Button></div>}
        </div>
      </Card>
    </div>
    <SaveBar dirty={cfg.dirty} saving={cfg.saving} onSave={cfg.save} onReset={cfg.reset} />
  </>;
}

// ───────── Pull wizard ─────────

type Target = { kind: "here" } | { kind: "server"; id: string } | { kind: "invite"; resolved: Resolved | null };

function PullTab({ d, reload, preset, clearPreset }: { d: Overview; reload: () => void; preset: string[]; clearPreset: () => void }) {
  const { guildId } = useGuild();
  const cfg = useGuildConfig();
  const toast = useToast(); const confirm = useConfirm();
  const me = useApi<{ guilds: { id: string; name: string; icon: string | null; inGuild: boolean; level: string }[] }>("/api/me");
  const restorable = d.sources.filter((s) => s.restorable > 0);
  const [source, setSource] = useState(restorable[0]?.id ?? "");
  const [target, setTarget] = useState<Target>({ kind: "here" });
  const [invite, setInvite] = useState("");
  const [o, setO] = useState<PullOptions>({ ...DEFAULTS, memberIds: preset });
  const [who, setWho] = useState<"all" | "roles" | "dates" | "picked">(preset.length ? "picked" : "all");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const roles = useApi<{ name: string; count: number }[]>(source ? `/api/guilds/${guildId}/member-backup/roles?source=${source}` : null);
  useEffect(() => { if (preset.length) { setO((x) => ({ ...x, memberIds: preset })); setWho("picked"); } }, [preset]);
  useEffect(() => { setPreview(null); }, [source, target, o, who]);
  const others = (me.data?.guilds ?? []).filter((g) => g.inGuild && g.id !== guildId && ["admin", "owner"].includes(g.level));
  const targetId = target.kind === "here" ? guildId : target.kind === "server" ? target.id : target.resolved?.botPresent && target.resolved.canManage ? target.resolved.guild.id : null;
  const targetName = target.kind === "here" ? "this server" : target.kind === "server" ? others.find((g) => g.id === target.id)?.name ?? "that server" : target.resolved?.guild.name ?? "that server";
  const status = useApi<{ status: Status }>(targetId && targetId !== guildId ? `/api/guilds/${guildId}/member-backup/pull-status?target=${targetId}` : null, { refreshMs: 3_000 });
  const live = targetId === guildId ? d.status : status.data?.status ?? null;
  const opts: PullOptions = { ...o, hadRoles: who === "roles" ? o.hadRoles : [], since: who === "dates" ? o.since : null, until: who === "dates" ? o.until : null, memberIds: who === "picked" ? o.memberIds : [], giveRoleIds: targetId === guildId ? o.giveRoleIds : [] };
  const set = (p: Partial<PullOptions>) => setO((x) => ({ ...x, ...p }));

  if (!d.canPull) return <Empty title="Only the server owner can pull members" />;
  if (!restorable.length) return <Empty title="No backed-up members yet">Turn on Verify with Discord or post a “Back me up” button on the Overview tab.</Empty>;

  async function resolve() {
    setBusy("look");
    try { setTarget({ kind: "invite", resolved: await api<Resolved>(`/api/guilds/${guildId}/member-backup/resolve-invite`, { body: { invite } }) }); }
    catch (e) { setTarget({ kind: "invite", resolved: null }); toast((e as Error).message, true); } finally { setBusy(null); }
  }
  async function doPreview() {
    if (!targetId) return;
    setBusy("preview");
    try { setPreview(await api<Preview>(`/api/guilds/${guildId}/member-backup/preview`, { body: { sourceGuildId: source, targetGuildId: targetId, options: opts } })); }
    catch (e) { toast((e as Error).message, true); } finally { setBusy(null); }
  }
  async function start() {
    if (!targetId) return;
    const src = restorable.find((s) => s.id === source);
    if (!(await confirm({ title: `Pull members into ${targetName}?`, confirm: "Start pull", body: <>MOTH adds {preview ? <b>{fmtNum(preview.willAdd)}</b> : "the matching"} members backed up from <b>{src?.name}</b>{preview ? <> — about {dur(preview.seconds)}</> : null}. It runs in the background; you can pause or stop it any time.</> }))) return;
    setBusy("start");
    try { await api(`/api/guilds/${guildId}/member-backup/pull`, { body: { sourceGuildId: source, targetGuildId: targetId, options: opts } }); toast("Pull started"); clearPreset(); reload(); void status.reload(); }
    catch (e) { toast((e as Error).message, true); } finally { setBusy(null); }
  }

  return <>
    <QuickInvitePull d={d} reload={reload} />
    {live?.running && <LivePull status={live} targetGuildId={targetId ?? undefined} reload={() => { reload(); void status.reload(); }} title={`Pulling into ${targetName}`} />}
    <div className="grid g2">
      <Card title="1 · Whose members" subtitle="Backups from servers you own — including ones that were deleted.">
        <div className="stack">{restorable.map((s) => <label key={s.id} className={`list-item ${source === s.id ? "on" : ""}`} style={{ cursor: "pointer" }}>
          <input type="radio" name="src" checked={source === s.id} onChange={() => setSource(s.id)} />
          <div className="grow"><b>{s.name}</b> {s.id === guildId ? <Chip tone="info">this server</Chip> : !s.active ? <Chip tone="crim">gone</Chip> : null}<div className="small faint">{fmtNum(s.restorable)} members · last backup {s.last ? timeAgo(s.last) : "—"}</div></div>
        </label>)}</div>
      </Card>

      <Card title="2 · Into which server">
        <div className="stack">
          <label className="row" style={{ cursor: "pointer" }}><input type="radio" checked={target.kind === "here"} onChange={() => setTarget({ kind: "here" })} /> <span>This server</span></label>
          <label className="row" style={{ cursor: "pointer" }}><input type="radio" checked={target.kind === "server"} onChange={() => setTarget({ kind: "server", id: others[0]?.id ?? "" })} disabled={!others.length} /> <span className={others.length ? "" : "faint"}>Another server I manage{others.length ? "" : " (none with MOTH yet)"}</span></label>
          {target.kind === "server" && <Select value={target.id} onChange={(v) => setTarget({ kind: "server", id: v })} options={others.map((g) => ({ value: g.id, label: g.name }))} />}
          <label className="row" style={{ cursor: "pointer" }}><input type="radio" checked={target.kind === "invite"} onChange={() => setTarget({ kind: "invite", resolved: null })} /> <span>A server by invite link</span></label>
          {target.kind === "invite" && <>
            <div className="row wrap"><div className="grow" style={{ minWidth: 200 }}><Input placeholder="https://discord.gg/your-invite" value={invite} onChange={(e) => { setInvite(e.target.value); setTarget({ kind: "invite", resolved: null }); }} onKeyDown={(e) => e.key === "Enter" && invite.trim() && resolve()} /></div><Button onClick={resolve} loading={busy === "look"} disabled={!invite.trim()}>Find</Button></div>
            {target.resolved && <div className="card flat">
              <div className="row">{target.resolved.guild.iconUrl ? <img src={target.resolved.guild.iconUrl} alt="" width={36} height={36} style={{ borderRadius: 10 }} /> : <span className="srv-icon">{target.resolved.guild.name.slice(0, 1)}</span>}
                <div className="grow"><b>{target.resolved.guild.name}</b><div className="small faint">{target.resolved.guild.memberCount != null ? `${fmtNum(target.resolved.guild.memberCount)} members` : ""}</div></div>
                {target.resolved.botPresent ? <Chip tone="ok">MOTH is here</Chip> : <Chip tone="warn">Add MOTH first</Chip>}</div>
              {!target.resolved.botPresent ? <div className="row wrap mt"><a className="btn primary sm" href={target.resolved.addBotUrl} target="_blank" rel="noreferrer">Add MOTH to {target.resolved.guild.name}</a><Button size="sm" onClick={resolve}>I&apos;ve added it — check again</Button></div>
                : !target.resolved.canManage ? <div className="small mt" style={{ color: "#f59e0b" }}>You need Manage Server there.</div> : null}
            </div>}
          </>}
        </div>
      </Card>
    </div>

    <div className="grid g2 mt">
      <Card title="3 · Who to bring">
        <div className="stack">
          <Select value={who} onChange={(v) => setWho(v as typeof who)} options={[{ value: "all", label: "Everyone who's backed up" }, { value: "roles", label: "Only members who had certain roles" }, { value: "dates", label: "Only members backed up in a date range" }, { value: "picked", label: `Only members I picked${o.memberIds.length ? ` (${o.memberIds.length})` : ""}` }]} />
          {who === "roles" && <div className="row wrap" style={{ gap: 6 }}>{!roles.data ? <Skeleton h={30} /> : !roles.data.length ? <span className="small faint">No roles saved yet — use “Update saved roles” on the Overview tab.</span> : roles.data.map((r) => { const on = o.hadRoles.includes(r.name); return <button type="button" key={r.name} className={`chip ${on ? "crim" : ""}`} onClick={() => set({ hadRoles: on ? o.hadRoles.filter((x) => x !== r.name) : [...o.hadRoles, r.name] })}>{r.name} <span className="faint">{r.count}</span></button>; })}</div>}
          {who === "dates" && <div className="grid g2"><Field label="Backed up from"><Input type="date" value={o.since?.slice(0, 10) ?? ""} onChange={(e) => set({ since: e.target.value ? new Date(e.target.value).toISOString() : null })} /></Field><Field label="to"><Input type="date" value={o.until?.slice(0, 10) ?? ""} onChange={(e) => set({ until: e.target.value ? new Date(`${e.target.value}T23:59:59`).toISOString() : null })} /></Field></div>}
          {who === "picked" && <div className="small muted">{o.memberIds.length ? `${o.memberIds.length} member(s) picked on the Backed-up members tab.` : "Pick members on the Backed-up members tab, then press “Pull selected”."}</div>}
          <div className="grid g2">
            <Field label="At most" hint="0 = no limit"><NumberInput value={o.limit} min={0} max={100000} onChange={(v) => set({ limit: v })} /></Field>
            <Field label="Order"><Select value={o.order} onChange={(v) => set({ order: v as PullOptions["order"] })} options={[{ value: "oldest", label: "Longest-standing first" }, { value: "newest", label: "Most recent first" }]} /></Field>
          </div>
        </div>
      </Card>

      <Card title="4 · How they arrive">
        <ToggleRow title="Give back their old roles" description="Roles with the same name in the new server (never staff/admin roles)." checked={o.restoreRoles} onChange={(v) => set({ restoreRoles: v })} />
        <ToggleRow title="Keep their nicknames" checked={o.restoreNicknames} onChange={(v) => set({ restoreNicknames: v })} />
        <ToggleRow title="DM them a welcome" description={cfg.config?.memberBackup.pullMessage.slice(0, 90)} checked={o.dm} onChange={(v) => set({ dm: v })} />
        {targetId === guildId && <Field label="Also give everyone these roles" className="mt"><RoleMulti value={o.giveRoleIds} onChange={(v) => set({ giveRoleIds: v })} placeholder="The verified role is given automatically" /></Field>}
        <Field label="Speed" className="mt"><Select value={o.speed} onChange={(v) => set({ speed: v as PullOptions["speed"] })} options={[{ value: "safe", label: "Gentle — safest for very large pulls" }, { value: "normal", label: "Normal (recommended)" }, { value: "fast", label: "Fast" }]} /></Field>
        {cfg.config && <details className="mt"><summary className="small muted" style={{ cursor: "pointer" }}>Edit the welcome DM</summary>
          <Textarea rows={3} value={cfg.config.memberBackup.pullMessage} maxLength={1500} onChange={(e) => cfg.update("memberBackup", { pullMessage: e.target.value })} />
          <div className="small faint">{"{user} {server} {from}"}</div></details>}
      </Card>
    </div>

    <Card className="mt" accent>
      <div className="row wrap" style={{ gap: 12 }}>
        <div className="grow" style={{ minWidth: 220 }}>
          {!targetId ? <span className="muted">Choose the server to pull into.</span> : !preview ? <span className="muted">Check what will happen before you start.</span> : <div className="stack" style={{ gap: 6 }}>
            <div><b style={{ fontSize: 20 }}>{fmtNum(preview.willAdd)}</b> <span className="muted">members will be added to {targetName}</span> <span className="small faint">· about {dur(preview.seconds)}</span></div>
            <div className="row wrap"><Chip>{fmtNum(preview.already)} already there</Chip>{!!preview.revoked && <Chip tone="warn">{fmtNum(preview.revoked)} withdrew access</Chip>}{!!preview.filtered && <Chip>{fmtNum(preview.filtered)} filtered out</Chip>}{o.restoreRoles && <Chip tone="info">{fmtNum(preview.withRoles)} get roles back</Chip>}</div>
            {o.restoreRoles && preview.unmatchedRoles.length > 0 && <div className="small faint">No role named {preview.unmatchedRoles.slice(0, 6).join(", ")}{preview.unmatchedRoles.length > 6 ? "…" : ""} in {targetName} — create them first if you want them given back.</div>}
            {preview.sample.length > 0 && <div className="small faint">e.g. {preview.sample.join(", ")}</div>}
          </div>}
        </div>
        <Button onClick={doPreview} loading={busy === "preview"} disabled={!targetId || !source}>Preview</Button>
        <Button variant="primary" onClick={start} loading={busy === "start"} disabled={!targetId || !source || !!live?.running || (who === "picked" && !o.memberIds.length)} icon={<I.download />}>Start pull</Button>
      </div>
    </Card>
    <SaveBar dirty={cfg.dirty} saving={cfg.saving} onSave={cfg.save} onReset={cfg.reset} />
  </>;
}

// ───────── Members ─────────

function MembersTab({ sources, onPull }: { sources: Source[]; onPull: (ids: string[]) => void }) {
  const { guildId } = useGuild();
  const toast = useToast(); const confirm = useConfirm();
  const [source, setSource] = useState(sources.find((s) => s.id === guildId)?.id ?? sources[0]?.id ?? guildId);
  const [q, setQ] = useState(""); const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => { const t = setTimeout(() => { setSearch(q); setPage(0); }, 300); return () => clearTimeout(t); }, [q]);
  const list = useApi<{ total: number; page: number; rows: Member[] }>(`/api/guilds/${guildId}/member-backup/members?source=${source}&status=${status}&page=${page}&q=${encodeURIComponent(search)}`);
  const rows = list.data?.rows ?? [];
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  async function remove(m: Member) {
    if (!(await confirm({ title: `Remove ${m.username} from the backup?`, body: "They won't be pulled in future pulls unless they back up again.", danger: true, confirm: "Remove" }))) return;
    try { await api(`/api/guilds/${guildId}/member-backup/members/${m.userId}?source=${source}`, { method: "DELETE" }); void list.reload(); } catch (e) { toast((e as Error).message, true); }
  }
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / 50));
  return <Card title="Backed-up members" actions={<>
    {sources.length > 1 && <Select value={source} onChange={(v) => { setSource(v); setPage(0); setPicked(new Set()); }} options={sources.map((s) => ({ value: s.id, label: s.name }))} />}
    <a className="btn sm ghost" href={`/api/guilds/${guildId}/member-backup/export?source=${source}`}><I.download /> CSV</a></>}>
    <div className="row wrap mb">
      <div className="grow" style={{ minWidth: 200 }}><Input placeholder="Search name, nickname or ID…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <Select value={status} onChange={(v) => { setStatus(v); setPage(0); }} options={[{ value: "all", label: "All" }, { value: "active", label: "Can be pulled" }, { value: "revoked", label: "Withdrew access" }]} />
      {picked.size > 0 && <Button variant="primary" onClick={() => onPull([...picked])} icon={<I.download />}>Pull selected ({picked.size})</Button>}
    </div>
    {!list.data ? <Skeleton h={240} /> : !rows.length ? <Empty title={search ? "No matches" : "Nobody here yet"}>{search ? "Try another name." : "Members appear as they back themselves up."}</Empty> : <>
      <div className="table-wrap"><table className="t"><thead><tr><th style={{ width: 28 }}><input type="checkbox" aria-label="Select page" checked={rows.filter((r) => !r.revoked).every((r) => picked.has(r.userId))} onChange={(e) => setPicked((s) => { const n = new Set(s); rows.filter((r) => !r.revoked).forEach((r) => (e.target.checked ? n.add(r.userId) : n.delete(r.userId))); return n; })} /></th><th>Member</th><th>Roles</th><th>Backed up</th><th>Last pulled</th><th>Status</th><th /></tr></thead><tbody>
        {rows.map((m) => <tr key={m.userId}>
          <td><input type="checkbox" disabled={m.revoked} checked={picked.has(m.userId)} onChange={() => toggle(m.userId)} aria-label={`Select ${m.username}`} /></td>
          <td><div className="row" style={{ gap: 8 }}><img className="avatar" style={{ width: 26, height: 26 }} src={m.avatar ? `https://cdn.discordapp.com/avatars/${m.userId}/${m.avatar}.png?size=64` : "https://cdn.discordapp.com/embed/avatars/0.png"} alt="" /><div><b>{m.nickname ?? m.username}</b><div className="small faint mono">{m.nickname ? `@${m.username} · ` : ""}{m.userId}</div></div></div></td>
          <td className="small">{m.roleNames.slice(0, 3).join(", ") || <span className="faint">—</span>}{m.roleNames.length > 3 && <span className="faint"> +{m.roleNames.length - 3}</span>}</td>
          <td className="small faint nowrap" title={fmtDate(m.createdAt)}>{timeAgo(m.createdAt)}</td>
          <td className="small faint nowrap">{m.lastPulledAt ? timeAgo(m.lastPulledAt) : "—"}</td>
          <td>{m.revoked ? <Chip tone="warn">withdrew</Chip> : <Chip tone="ok">ready</Chip>}</td>
          <td className="nowrap">{!m.revoked && <Button size="sm" variant="ghost" onClick={() => onPull([m.userId])}>Pull</Button>}<Button size="sm" variant="ghost" icon={<I.trash />} onClick={() => remove(m)} aria-label="Remove" /></td>
        </tr>)}
      </tbody></table></div>
      <div className="row between mt small"><span className="faint">{fmtNum(list.data.total)} members{picked.size ? ` · ${picked.size} selected` : ""}</span>
        {pages > 1 && <div className="row"><Button size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button><span className="faint">{page + 1} / {pages}</span><Button size="sm" variant="ghost" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Button></div>}</div>
    </>}
  </Card>;
}

// ───────── History ─────────

function HistoryTab({ pulls }: { pulls: PullRow[] }) {
  if (!pulls.length) return <Empty title="No pulls yet">Every pull you run shows up here with its results.</Empty>;
  return <Card title="Past pulls">
    <div className="table-wrap"><table className="t"><thead><tr><th>When</th><th>From → into</th><th>Added</th><th>Already there</th><th>Roles back</th><th>Problems</th><th>Status</th></tr></thead><tbody>
      {pulls.map((p) => <tr key={p.id}>
        <td className="small nowrap" title={fmtDate(p.startedAt)}>{timeAgo(p.startedAt)}{p.finishedAt && <div className="faint">took {dur(Math.max(1, Math.round((+new Date(p.finishedAt) - +new Date(p.startedAt)) / 1000)))}</div>}</td>
        <td className="small"><b>{p.sourceName ?? p.sourceGuildId}</b> → <b>{p.targetName ?? p.targetGuildId}</b></td>
        <td><b>{fmtNum(p.added)}</b><span className="small faint"> / {fmtNum(p.total)}</span></td>
        <td className="small">{fmtNum(p.already)}</td>
        <td className="small">{fmtNum(p.rolesRestored)}</td>
        <td className="small">{p.revoked || p.failed ? <>{!!p.revoked && <Chip tone="warn">{p.revoked} withdrew</Chip>} {!!p.failed && <Chip tone="crim">{p.failed} failed</Chip>}</> : <span className="faint">—</span>}{p.error && <div className="faint">{p.error}</div>}</td>
        <td><Chip tone={STATUS_TONE[p.status]}>{p.status}</Chip></td>
      </tr>)}
    </tbody></table></div>
  </Card>;
}
