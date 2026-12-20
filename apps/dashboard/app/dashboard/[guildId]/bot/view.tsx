"use client";
import { useState } from "react";
import type { MessageTemplate } from "@moth/core/shared";
import { useGuild, useGuildConfig } from "@/components/guild";
import { api, fmtDate, timeAgo, useApi } from "@/components/hooks";
import { Button, Card, Chip, Empty, Field, Input, Modal, NumberInput, PageHead, SaveBar, Skeleton, Switch, Tabs, Textarea, ToggleRow, useConfirm, useToast } from "@/components/ui";
import { ChannelSelect, RoleMulti, RoleSelect, useNames } from "@/components/pickers";
import { MessageEditor } from "@/components/embed-editor";
import { I } from "@/components/icons";

type Tab = "updates" | "posts" | "applications" | "modmail" | "fun" | "profile";

export function BotView() {
  const [tab, setTab] = useState<Tab>("updates");
  return (
    <>
      <PageHead title="Bot" description="Game & content updates, scheduled posts and applications. Modmail, bump reminders, counting and image cards are in Features." />
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: "updates", label: "Game & content updates" }, { value: "posts", label: "Scheduled posts" }, { value: "applications", label: "Applications" },
      ]} />
      {tab === "updates" && <Updates />}{tab === "posts" && <Posts />}{tab === "applications" && <Applications />}
      {tab === "modmail" && <Modmail />}{tab === "fun" && <Fun />}{tab === "profile" && <Profile />}
    </>
  );
}

// ───────── Game & content updates ─────────
type FeedKind = "steam" | "youtube" | "reddit" | "github" | "rss";
type Feed = { id: string; kind: FeedKind; source: string; name: string; imageUrl: string | null; channelId: string; roleId: string | null; message: string; keywords: string[]; updatesOnly: boolean; enabled: boolean; lastCheckedAt: string | null; lastPostAt: string | null; lastError: string | null };
type Lookup = { source: string; name: string; imageUrl: string | null; preview: { id: string; title: string; url: string; date?: string }[] };
const KINDS: Record<FeedKind, { label: string; icon: string; placeholder: string; hint: string }> = {
  steam: { label: "Steam game", icon: "🎮", placeholder: "Game name or store link — e.g. Counter-Strike 2", hint: "Patch notes and updates straight from the game's Steam page." },
  youtube: { label: "YouTube channel", icon: "▶️", placeholder: "Channel link or @handle", hint: "New uploads." },
  github: { label: "GitHub releases", icon: "🐙", placeholder: "owner/repo or repo link", hint: "New releases of a project or mod." },
  reddit: { label: "Subreddit", icon: "👽", placeholder: "r/subreddit", hint: "New posts. Reddit blocks some hosting providers." },
  rss: { label: "Website / RSS", icon: "📰", placeholder: "https://site.com/feed", hint: "Any RSS or Atom feed — patch notes blogs, news sites, status pages." },
};

function Updates() {
  const { guildId } = useGuild();
  const toast = useToast(); const confirm = useConfirm(); const names = useNames();
  const q = useApi<Feed[]>(`/api/guilds/${guildId}/feeds`, { refreshMs: 60_000 });
  const [kind, setKind] = useState<FeedKind>("steam");
  const [input, setInput] = useState("");
  const [found, setFound] = useState<Lookup | null>(null);
  const [draft, setDraft] = useState({ channelId: null as string | null, roleId: null as string | null, message: "{title}", keywords: "", updatesOnly: true });
  const [busy, setBusy] = useState<string | null>(null);

  async function lookup() {
    setBusy("look");
    try { setFound(await api<Lookup>(`/api/guilds/${guildId}/feeds/lookup`, { body: { kind, input } })); } catch (e) { setFound(null); toast((e as Error).message, true); } finally { setBusy(null); }
  }
  async function add() {
    if (!found || !draft.channelId) return;
    setBusy("add");
    try {
      await api(`/api/guilds/${guildId}/feeds`, { body: { kind, source: found.source, name: found.name, imageUrl: found.imageUrl, channelId: draft.channelId, roleId: draft.roleId, message: draft.message, keywords: draft.keywords.split(",").map((k) => k.trim()).filter(Boolean), updatesOnly: draft.updatesOnly } });
      toast(`Following ${found.name} — new posts appear within ~10 minutes`); setFound(null); setInput(""); void q.reload();
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(null); }
  }
  const patch = async (f: Feed, b: Partial<Feed>) => { await api(`/api/guilds/${guildId}/feeds/${f.id}`, { method: "PATCH", body: b }); void q.reload(); };

  return <div className="stack" style={{ gap: 16 }}>
    <Card accent title="Follow something" subtitle="MOTH checks every 10 minutes and posts new items — game patch notes, uploads, releases, news.">
      <div className="row wrap">{(Object.keys(KINDS) as FeedKind[]).map((k) => <button key={k} type="button" className={`chip ${kind === k ? "crim" : ""}`} style={{ cursor: "pointer" }} onClick={() => { setKind(k); setFound(null); }}>{KINDS[k].icon} {KINDS[k].label}</button>)}</div>
      <div className="small faint mt">{KINDS[kind].hint}</div>
      <div className="row mt wrap"><div className="grow" style={{ minWidth: 240 }}><Input placeholder={KINDS[kind].placeholder} value={input} onChange={(e) => { setInput(e.target.value); setFound(null); }} onKeyDown={(e) => e.key === "Enter" && input.trim() && lookup()} /></div><Button onClick={lookup} loading={busy === "look"} disabled={!input.trim()}>Find</Button></div>
      {found && <div className="card flat mt">
        <div className="row">{found.imageUrl && <img src={found.imageUrl} alt="" style={{ height: 44, borderRadius: 6 }} />}<div className="grow"><b>{KINDS[kind].icon} {found.name}</b><div className="small faint">{found.preview.length ? `Latest: ${found.preview[0].title}` : "No posts yet"}</div></div></div>
        <div className="grid g2 mt">
          <Field label="Post in"><ChannelSelect value={draft.channelId} onChange={(v) => setDraft({ ...draft, channelId: v })} /></Field>
          <Field label="Ping role (optional)"><RoleSelect value={draft.roleId} onChange={(v) => setDraft({ ...draft, roleId: v })} placeholder="No ping" /></Field>
          <Field label="Message" hint="{title} {url} {source}"><Input value={draft.message} onChange={(e) => setDraft({ ...draft, message: e.target.value })} /></Field>
          <Field label="Only posts containing" hint="Comma separated, empty = everything"><Input placeholder="e.g. patch, season, hotfix" value={draft.keywords} onChange={(e) => setDraft({ ...draft, keywords: e.target.value })} /></Field>
        </div>
        {kind === "steam" && <ToggleRow title="Updates & patch notes only" description="Skip other news like sales and events" checked={draft.updatesOnly} onChange={(v) => setDraft({ ...draft, updatesOnly: v })} />}
        <div className="row mt" style={{ justifyContent: "flex-end" }}><Button variant="primary" onClick={add} loading={busy === "add"} disabled={!draft.channelId} icon={<I.plus />}>Follow</Button></div>
      </div>}
    </Card>
    {!q.data ? <Skeleton h={160} /> : !q.data.length ? <Card><Empty title="Not following anything yet">Try a Steam game your community plays.</Empty></Card> : <div className="grid g2">{q.data.map((f) => <Card key={f.id} title={<span>{KINDS[f.kind].icon} {f.name}</span>} subtitle={`${KINDS[f.kind].label} → ${names.channel(f.channelId)}${f.roleId ? ` · pings ${names.role(f.roleId)}` : ""}`} actions={<Switch checked={f.enabled} onChange={(v) => patch(f, { enabled: v })} />}>
      <div className="row wrap small faint">
        {f.keywords.length > 0 && <Chip>only: {f.keywords.join(", ")}</Chip>}{f.kind === "steam" && f.updatesOnly && <Chip>updates only</Chip>}
        <span>checked {timeAgo(f.lastCheckedAt)}</span><span>last post {f.lastPostAt ? timeAgo(f.lastPostAt) : "—"}</span>
      </div>
      {f.lastError && <div className="small mt" style={{ color: "#f59e0b" }}>⚠ {f.lastError}</div>}
      <div className="row mt">
        <Button size="sm" loading={busy === f.id} onClick={async () => { setBusy(f.id); try { const r = await api<{ title: string }>(`/api/guilds/${guildId}/feeds/${f.id}/send-latest`, { body: {} }); toast(`Posted: ${r.title}`); void q.reload(); } catch (e) { toast((e as Error).message, true); } finally { setBusy(null); } }} icon={<I.send />}>Send latest now</Button>
        <Button size="sm" variant="ghost" icon={<I.trash />} onClick={async () => { if (await confirm({ title: `Stop following ${f.name}?`, body: "MOTH stops posting its updates.", danger: true, confirm: "Remove" })) { await api(`/api/guilds/${guildId}/feeds/${f.id}`, { method: "DELETE" }); void q.reload(); } }} />
      </div>
    </Card>)}</div>}
  </div>;
}

// ───────── Scheduled posts ─────────
type Post = { id?: string; name: string; channelId: string | null; message: MessageTemplate; cron: string | null; runAt: string | null; timezone: string; pingRoleId: string | null; enabled: boolean; lastRunAt?: string | null };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function describeCron(c: string | null) {
  const m = c && /^(\d+) (\d+) \* \* ([\d,*]+)$/.exec(c);
  if (!m) return c ?? "";
  const t = `${m[2].padStart(2, "0")}:${m[1].padStart(2, "0")}`;
  return m[3] === "*" ? `Every day at ${t}` : `${m[3].split(",").map((d) => DAYS[Number(d)]).join(", ")} at ${t}`;
}
function Posts() {
  const { guildId } = useGuild();
  const toast = useToast(); const confirm = useConfirm(); const names = useNames();
  const cfg = useGuildConfig();
  const q = useApi<Post[]>(`/api/guilds/${guildId}/posts`);
  const [edit, setEdit] = useState<Post | null>(null);
  const [mode, setMode] = useState<"repeat" | "once">("repeat");
  const [time, setTime] = useState("18:00"); const [days, setDays] = useState<number[]>([5]);
  const blank = (): Post => ({ name: "Weekly announcement", channelId: null, message: { embed: { title: "📣 Announcement", description: "Write your message here.", color: "#C9ACFF" } }, cron: null, runAt: null, timezone: cfg.config?.general.timezone ?? "UTC", pingRoleId: null, enabled: true });
  async function save() {
    if (!edit) return;
    const [h, m] = time.split(":").map(Number);
    const body = { ...edit, cron: mode === "repeat" ? `${m || 0} ${h || 0} * * ${days.length && days.length < 7 ? [...days].sort().join(",") : "*"}` : null, runAt: mode === "once" ? edit.runAt : null };
    try { const { id, lastRunAt, ...rest } = body; void lastRunAt; await api(id ? `/api/guilds/${guildId}/posts/${id}` : `/api/guilds/${guildId}/posts`, { method: id ? "PATCH" : "POST", body: rest }); toast("Scheduled"); setEdit(null); void q.reload(); }
    catch (e) { toast((e as Error).message, true); }
  }
  return <div className="stack" style={{ gap: 16 }}>
    <div className="row" style={{ justifyContent: "flex-end" }}><Button variant="primary" icon={<I.plus />} onClick={() => { setEdit(blank()); setMode("repeat"); setTime("18:00"); setDays([5]); }}>New scheduled post</Button></div>
    {!q.data ? <Skeleton h={160} /> : !q.data.length ? <Card><Empty title="No scheduled posts">Announcements, reminders, weekly events — written once, posted automatically.</Empty></Card> : <div className="grid g2">{q.data.map((p) => <Card key={p.id} title={p.name} subtitle={`${p.cron ? describeCron(p.cron) : p.runAt ? `Once · ${fmtDate(p.runAt)}` : ""} (${p.timezone}) → ${names.channel(p.channelId)}`} actions={<Switch checked={p.enabled} onChange={async (v) => { await api(`/api/guilds/${guildId}/posts/${p.id}`, { method: "PATCH", body: { enabled: v } }); void q.reload(); }} />}>
      <div className="small faint">Last posted {timeAgo(p.lastRunAt)}</div>
      <div className="row mt">
        <Button size="sm" icon={<I.edit />} onClick={() => { setEdit(p); setMode(p.cron ? "repeat" : "once"); const m = p.cron && /^(\d+) (\d+) \* \* ([\d,*]+)$/.exec(p.cron); if (m) { setTime(`${m[2].padStart(2, "0")}:${m[1].padStart(2, "0")}`); setDays(m[3] === "*" ? [0, 1, 2, 3, 4, 5, 6] : m[3].split(",").map(Number)); } }}>Edit</Button>
        <Button size="sm" icon={<I.send />} onClick={async () => { try { await api(`/api/guilds/${guildId}/posts/${p.id}/send`, { body: {} }); toast("Posted"); } catch (e) { toast((e as Error).message, true); } }}>Post now</Button>
        <Button size="sm" variant="ghost" icon={<I.trash />} onClick={async () => { if (await confirm({ title: `Delete "${p.name}"?`, body: "It won't be posted again.", danger: true })) { await api(`/api/guilds/${guildId}/posts/${p.id}`, { method: "DELETE" }); void q.reload(); } }} />
      </div>
    </Card>)}</div>}
    <Modal open={!!edit} onClose={() => setEdit(null)} wide title={edit?.id ? "Edit scheduled post" : "New scheduled post"} footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={save} disabled={!edit?.channelId || (mode === "once" && !edit?.runAt)} icon={<I.check />}>Save</Button></>}>
      {edit && <div className="stack">
        <div className="grid g2"><Field label="Name"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field><Field label="Channel"><ChannelSelect value={edit.channelId} onChange={(v) => setEdit({ ...edit, channelId: v })} /></Field></div>
        <div className="row wrap"><button type="button" className={`chip ${mode === "repeat" ? "crim" : ""}`} style={{ cursor: "pointer" }} onClick={() => setMode("repeat")}>🔁 Repeat</button><button type="button" className={`chip ${mode === "once" ? "crim" : ""}`} style={{ cursor: "pointer" }} onClick={() => setMode("once")}>📅 Once</button></div>
        {mode === "repeat" ? <div className="grid g2"><Field label="Time"><Input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field><Field label="Days"><div className="row wrap">{DAYS.map((d, n) => <button key={d} type="button" className={`chip ${days.includes(n) ? "crim" : ""}`} style={{ cursor: "pointer" }} onClick={() => setDays(days.includes(n) ? days.filter((x) => x !== n) : [...days, n])}>{d}</button>)}</div></Field></div>
          : <Field label="Date & time"><Input type="datetime-local" value={edit.runAt ? new Date(new Date(edit.runAt).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ""} onChange={(e) => setEdit({ ...edit, runAt: e.target.value ? new Date(e.target.value).toISOString() : null })} /></Field>}
        <div className="grid g2"><Field label="Timezone" hint="IANA name, e.g. Europe/London"><Input value={edit.timezone} onChange={(e) => setEdit({ ...edit, timezone: e.target.value })} /></Field><Field label="Ping role (optional)"><RoleSelect value={edit.pingRoleId} onChange={(v) => setEdit({ ...edit, pingRoleId: v })} placeholder="No ping" /></Field></div>
        <MessageEditor value={edit.message} onChange={(m) => setEdit({ ...edit, message: m })} />
      </div>}
    </Modal>
  </div>;
}

// ───────── Applications ─────────
type Form = { id?: string; name: string; description: string; questions: { label: string; placeholder?: string; long?: boolean; required?: boolean }[]; reviewChannelId: string | null; panelChannelId: string | null; panelMessageId?: string | null; acceptRoleIds: string[]; reviewerRoleIds: string[]; cooldownDays: number; enabled: boolean };
type App = { id: number; formId: string; userId: string; username: string; status: string; reason: string | null; createdAt: string; answers: { question: string; answer: string }[] };
const blankForm = (): Form => ({ name: "Staff application", description: "Want to help run the server? Tell us a little about yourself.", questions: [{ label: "How old are you?", required: true }, { label: "Why do you want to join the team?", long: true, required: true }, { label: "Any previous experience?", long: true, required: false }], reviewChannelId: null, panelChannelId: null, acceptRoleIds: [], reviewerRoleIds: [], cooldownDays: 7, enabled: true });
function Applications() {
  const { guildId } = useGuild();
  const toast = useToast(); const confirm = useConfirm(); const names = useNames();
  const q = useApi<{ forms: Form[]; recent: App[] }>(`/api/guilds/${guildId}/applications`, { refreshMs: 30_000 });
  const [edit, setEdit] = useState<Form | null>(null);
  const [view, setView] = useState<App | null>(null);
  async function save(publish: boolean) {
    if (!edit) return;
    try {
      const { id, panelMessageId, ...b } = edit; void panelMessageId;
      const row = await api<Form>(id ? `/api/guilds/${guildId}/applications/${id}` : `/api/guilds/${guildId}/applications`, { method: id ? "PATCH" : "POST", body: b });
      if (publish) await api(`/api/guilds/${guildId}/applications/${row.id}/publish`, { body: {} });
      toast(publish ? "Saved & Apply button posted" : "Saved"); setEdit(null); void q.reload();
    } catch (e) { toast((e as Error).message, true); }
  }
  const formName = (id: string) => q.data?.forms.find((f) => f.id === id)?.name ?? "Form";
  return <div className="stack" style={{ gap: 16 }}>
    <div className="row" style={{ justifyContent: "flex-end" }}><Button variant="primary" icon={<I.plus />} onClick={() => setEdit(blankForm())}>New application form</Button></div>
    {!q.data ? <Skeleton h={160} /> : <>
      {!q.data.forms.length ? <Card><Empty title="No application forms">Staff applications, partner requests, event sign-ups… members press Apply and fill in a form.</Empty></Card> : <div className="grid g2">{q.data.forms.map((f) => <Card key={f.id} title={f.name} subtitle={`${f.questions.length} questions · reviewed in ${names.channel(f.reviewChannelId)}`} actions={f.panelMessageId ? <Chip tone="ok">posted</Chip> : <Chip tone="warn">not posted</Chip>}>
        <div className="row wrap small faint">{f.acceptRoleIds.map((r) => <Chip key={r}>gives {names.role(r)}</Chip>)}<span>{q.data!.recent.filter((a) => a.formId === f.id && a.status === "pending").length} waiting</span></div>
        <div className="row mt"><Button size="sm" icon={<I.edit />} onClick={() => setEdit(f)}>Edit</Button><Button size="sm" icon={<I.send />} onClick={async () => { try { await api(`/api/guilds/${guildId}/applications/${f.id}/publish`, { body: {} }); toast("Apply button posted"); void q.reload(); } catch (e) { toast((e as Error).message, true); } }}>Post Apply button</Button>
          <Button size="sm" variant="ghost" icon={<I.trash />} onClick={async () => { if (await confirm({ title: `Delete "${f.name}"?`, body: "Its applications are deleted too.", danger: true })) { await api(`/api/guilds/${guildId}/applications/${f.id}`, { method: "DELETE" }); void q.reload(); } }} /></div>
      </Card>)}</div>}
      <Card title="Recent applications" subtitle="Accept or deny from the review channel in Discord — the member is DMed and roles are given automatically.">
        {!q.data.recent.length ? <Empty title="No applications yet" /> : <div className="table-wrap"><table className="t"><thead><tr><th>#</th><th>Form</th><th>Member</th><th>Status</th><th>When</th><th /></tr></thead><tbody>
          {q.data.recent.map((a) => <tr key={a.id}><td className="mono small">{a.id}</td><td>{formName(a.formId)}</td><td>{a.username}</td><td><Chip tone={a.status === "accepted" ? "ok" : a.status === "denied" ? "crim" : "warn"}>{a.status}</Chip></td><td className="small faint">{timeAgo(a.createdAt)}</td><td className="right"><Button size="sm" onClick={() => setView(a)}>View</Button></td></tr>)}
        </tbody></table></div>}
      </Card>
    </>}
    <Modal open={!!view} onClose={() => setView(null)} title={view ? `${formName(view.formId)} · ${view.username}` : ""}>{view && <div className="stack">{view.answers.map((a, n) => <div key={n}><div className="field-label">{a.question}</div><div style={{ whiteSpace: "pre-wrap" }}>{a.answer}</div></div>)}{view.reason && <div className="small faint">Staff note: {view.reason}</div>}</div>}</Modal>
    <Modal open={!!edit} onClose={() => setEdit(null)} wide title={edit?.id ? "Edit form" : "New application form"} footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button onClick={() => save(false)}>Save</Button><Button variant="primary" onClick={() => save(true)} disabled={!edit?.panelChannelId || !edit?.reviewChannelId}>Save & post</Button></>}>
      {edit && <div className="stack">
        <div className="grid g2"><Field label="Name"><Input value={edit.name} maxLength={100} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field><Field label="Cooldown between applications (days)"><NumberInput value={edit.cooldownDays} min={0} max={365} onChange={(v) => setEdit({ ...edit, cooldownDays: v })} /></Field></div>
        <Field label="Description (shown on the Apply panel)"><Textarea value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
        <div className="grid g2"><Field label="Apply button channel"><ChannelSelect value={edit.panelChannelId} onChange={(v) => setEdit({ ...edit, panelChannelId: v })} /></Field><Field label="Review channel (staff)"><ChannelSelect value={edit.reviewChannelId} onChange={(v) => setEdit({ ...edit, reviewChannelId: v })} /></Field>
          <Field label="Roles given when accepted"><RoleMulti value={edit.acceptRoleIds} onChange={(v) => setEdit({ ...edit, acceptRoleIds: v })} /></Field><Field label="Who can review" hint="Manage Server can always review"><RoleMulti value={edit.reviewerRoleIds} onChange={(v) => setEdit({ ...edit, reviewerRoleIds: v })} /></Field></div>
        <div className="row between"><div className="field-label">Questions (up to 5 — Discord's form limit)</div><Button size="sm" icon={<I.plus />} disabled={edit.questions.length >= 5} onClick={() => setEdit({ ...edit, questions: [...edit.questions, { label: "New question", required: true }] })}>Add</Button></div>
        {edit.questions.map((qq, n) => <div key={n} className="grid" style={{ gridTemplateColumns: "1fr auto auto auto", alignItems: "center" }}>
          <Input value={qq.label} maxLength={45} onChange={(e) => setEdit({ ...edit, questions: edit.questions.map((x, j) => (j === n ? { ...x, label: e.target.value } : x)) })} />
          <label className="row small"><input type="checkbox" checked={!!qq.long} onChange={(e) => setEdit({ ...edit, questions: edit.questions.map((x, j) => (j === n ? { ...x, long: e.target.checked } : x)) })} />Long</label>
          <label className="row small"><input type="checkbox" checked={qq.required ?? true} onChange={(e) => setEdit({ ...edit, questions: edit.questions.map((x, j) => (j === n ? { ...x, required: e.target.checked } : x)) })} />Required</label>
          <Button size="sm" variant="ghost" icon={<I.trash />} disabled={edit.questions.length <= 1} onClick={() => setEdit({ ...edit, questions: edit.questions.filter((_, j) => j !== n) })} />
        </div>)}
      </div>}
    </Modal>
  </div>;
}

// ───────── Modmail ─────────
export function Modmail() {
  const cfg = useGuildConfig();
  if (!cfg.config) return <Skeleton h={200} />;
  const m = cfg.config.modmail;
  const set = (p: Partial<typeof m>) => cfg.update("modmail", p);
  return <><div className="grid g2">
    <Card title="Modmail" subtitle="Members DM MOTH to reach staff privately. Each conversation becomes a thread staff reply in." actions={<Switch checked={m.enabled} onChange={(v) => set({ enabled: v })} />}>
      <div className="stack">
        <Field label="Staff channel" hint="Make it staff-only — a thread is opened here per member"><ChannelSelect value={m.channelId} onChange={(v) => set({ channelId: v })} /></Field>
        <Field label="Staff roles (can close conversations)"><RoleMulti value={m.staffRoleIds} onChange={(v) => set({ staffRoleIds: v })} /></Field>
        <Field label="Ping on new conversations"><RoleMulti value={m.pingRoleIds} onChange={(v) => set({ pingRoleIds: v })} /></Field>
        <Field label="Auto-reply to the member"><Textarea value={m.greeting} maxLength={1000} onChange={(e) => set({ greeting: e.target.value })} /></Field>
        <ToggleRow title="Anonymous staff replies" description="Members see “Server staff” instead of the staff member's name" checked={m.anonymousStaff} onChange={(v) => set({ anonymousStaff: v })} />
      </div>
    </Card>
    <Card title="How it works"><div className="stack small muted">
      <div>1. A member sends MOTH a DM. If they share several servers with modmail, MOTH asks which one.</div>
      <div>2. A thread opens in your staff channel with who they are, their roles and account age.</div>
      <div>3. Anything staff type in the thread is sent to the member. Start a message with <b>#</b> to leave a staff-only note.</div>
      <div>4. Press <b>Close</b> on the first message to end it — the member is told and the thread is locked.</div>
    </div></Card>
  </div><SaveBar dirty={cfg.dirty} saving={cfg.saving} onSave={cfg.save} onReset={cfg.reset} /></>;
}

// ───────── Bump & counting ─────────
export function Fun() {
  const cfg = useGuildConfig();
  if (!cfg.config) return <Skeleton h={200} />;
  const { bump: b, counting: c } = cfg.config;
  return <><div className="grid g2">
    <Card title="Bump reminder" subtitle="When someone bumps with Disboard, MOTH thanks them and reminds everyone 2 hours later — in the same channel." actions={<Switch checked={b.enabled} onChange={(v) => cfg.update("bump", { enabled: v })} />}>
      <div className="stack">
        <Field label="Ping role"><RoleSelect value={b.roleId} onChange={(v) => cfg.update("bump", { roleId: v })} placeholder="No ping" /></Field>
        <Field label="Reminder message"><Input value={b.message} maxLength={500} onChange={(e) => cfg.update("bump", { message: e.target.value })} /></Field>
        <ToggleRow title="Thank the bumper" checked={b.thank} onChange={(v) => cfg.update("bump", { thank: v })} />
      </div>
    </Card>
    <Card title="Counting channel" subtitle="Members count up one number at a time. MOTH reacts ✅ and keeps the record." actions={<Switch checked={c.enabled} onChange={(v) => cfg.update("counting", { enabled: v })} />}>
      <div className="stack">
        <Field label="Channel"><ChannelSelect value={c.channelId} onChange={(v) => cfg.update("counting", { channelId: v })} /></Field>
        <ToggleRow title="No counting twice in a row" checked={c.alternate} onChange={(v) => cfg.update("counting", { alternate: v })} />
        <ToggleRow title="Start over on a mistake" description="Off = wrong numbers are just deleted" checked={c.resetOnMistake} onChange={(v) => cfg.update("counting", { resetOnMistake: v })} />
      </div>
    </Card>
  </div><SaveBar dirty={cfg.dirty} saving={cfg.saving} onSave={cfg.save} onReset={cfg.reset} /></>;
}

// ───────── Profile & cards ─────────
export function Profile() {
  const cfg = useGuildConfig();
  if (!cfg.config) return <Skeleton h={200} />;
  const { bot, cards } = cfg.config;
  return <><div className="grid g2">
    <Card title="MOTH in this server">
      <Field label="Nickname" hint="Empty = MOTH's normal name. Applied within a few seconds of saving."><Input value={bot.nickname} maxLength={32} placeholder="MOTH" onChange={(e) => cfg.update("bot", { nickname: e.target.value })} /></Field>
      <div className="small faint mt">MOTH's avatar and status are shared by every server, so they're set in the Discord Developer Portal.</div>
    </Card>
    <Card title="Image cards" subtitle="Discord embeds use text by default. Your own uploaded artwork stays visible.">
      <ToggleRow title="Generate images" description="Add artwork to server stats, achievements and new or republished panels." checked={cards.images} onChange={images => cfg.update("cards", { images })} />
      {cards.images && <>
      <ToggleRow title="Rank, profile, leaderboard and level-up cards" checked={cards.rank} onChange={(v) => cfg.update("cards", { rank: v })} />
      <ToggleRow title="Welcome card" description="Added to the welcome message (Automation → Welcome)" checked={cards.welcome} onChange={(v) => cfg.update("cards", { welcome: v })} />
      <div className="grid g2 mt"><Field label="Accent colour"><Input type="color" value={cards.accentColor} onChange={(e) => cfg.update("cards", { accentColor: e.target.value.toUpperCase() })} style={{ height: 40, padding: 4 }} /></Field>
        <Field label="Welcome card title" hint="{server} supported"><Input value={cards.welcomeText} maxLength={80} onChange={(e) => cfg.update("cards", { welcomeText: e.target.value })} /></Field></div>
      </>}
    </Card>
  </div><SaveBar dirty={cfg.dirty} saving={cfg.saving} onSave={cfg.save} onReset={cfg.reset} /></>;
}

