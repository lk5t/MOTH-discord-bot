"use client";
import Link from "next/link";
import { useState } from "react";
import type { GuildConfig } from "@moth/core/shared";
import { useGuild, useGuildConfig } from "@/components/guild";
import { api, fmtDate, timeAgo, useApi, useLive } from "@/components/hooks";
import { Button, Card, Chip, Empty, Field, Modal, NumberInput, PageHead, SaveBar, Select, Seg, Skeleton, Tabs, ToggleRow, useConfirm, useToast } from "@/components/ui";
import { ChannelMulti, ChannelSelect, RoleMulti, RoleSelect } from "@/components/pickers";
import { BarList } from "@/components/charts";
import { I } from "@/components/icons";

type Ev = { id: number; type: string; severity: string; summary: string; userId: string | null; details: Record<string, unknown> | null; actionTaken: string | null; createdAt: string };
type SecData = { events: Ev[]; state: { raidMode: boolean; raidModeUntil: string | null; lockdown: boolean } | null; byType: { type: string; n: number }[] };

const SENS = [
  { value: "low", label: "Low", desc: "Very few interventions. Large join spikes only; suspicious accounts are only flagged." },
  { value: "medium", label: "Medium", desc: "Balanced defaults for most communities." },
  { value: "high", label: "High", desc: "Reacts to smaller spikes and flags more accounts. Good for public / partnered servers." },
  { value: "paranoid", label: "Paranoid", desc: "Maximum protection. Expect occasional false positives; review the security log." },
] as const;

export function SecurityView() {
  const { guildId, can } = useGuild();
  const toast = useToast(); const confirm = useConfirm();
  const q = useApi<SecData>(`/api/guilds/${guildId}/security`);
  useLive(guildId, ["security.event"], () => void q.reload());
  const cfg = useGuildConfig();
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<Ev | null>(null);

  async function lockdown(enable: boolean) {
    if (enable && !(await confirm({ title: "Lock down the server?", danger: true, confirm: "Lock down", body: "Every public channel will be locked (no sending, reacting, threads or voice). Exact permissions are saved and restored when you lift the lockdown." }))) return;
    setBusy(true);
    try { const r = await api<{ channels: number }>(`/api/guilds/${guildId}/security/lockdown`, { body: { enable } }); toast(enable ? `Locked ${r.channels} channels` : `Restored ${r.channels} channels`); void q.reload(); }
    catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  }
  async function raid(enable: boolean) {
    setBusy(true);
    try { await api(`/api/guilds/${guildId}/security/raid-mode`, { body: { enable } }); toast(enable ? "Raid mode enabled" : "Raid mode ended"); void q.reload(); }
    catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  }
  const st = q.data?.state;
  const sev = (s: string) => (["high", "critical"].includes(s) ? "crim" : s === "medium" ? "warn" : s === "info" ? "ok" : "info") as "crim";
  return (
    <>
      <PageHead title="Security" description="Live protection status. Emergency buttons are here; protection settings live in Features." actions={can("admin") && <Link className="btn" href={`/dashboard/${guildId}/features`}><I.settings /> Protection settings</Link>} />
      <div className="stack" style={{ gap: 16 }}>
        <div className="grid g3">
          <Card accent={!!st?.lockdown} title="Lockdown" subtitle={st?.lockdown ? "Public channels are locked" : "Server is open"} actions={<span className={`dot ${st?.lockdown ? "bad pulse" : "ok"}`} />}>
            {can("admin") && (st?.lockdown ? <Button onClick={() => lockdown(false)} loading={busy} icon={<I.unlock />}>Lift lockdown & restore</Button> : <Button variant="danger" onClick={() => lockdown(true)} loading={busy} icon={<I.lock />}>Emergency lockdown</Button>)}
          </Card>
          <Card accent={!!st?.raidMode} title="Raid mode" subtitle={st?.raidMode ? `Active${st.raidModeUntil ? ` · auto-recovers ${timeAgo(st.raidModeUntil).replace(" ago", "")}` : ""}` : "Not active"} actions={<span className={`dot ${st?.raidMode ? "bad pulse" : "ok"}`} />}>
            {can("admin") && (st?.raidMode ? <Button onClick={() => raid(false)} loading={busy}>End raid mode</Button> : <Button onClick={() => raid(true)} loading={busy} variant="danger">Enable raid mode</Button>)}
          </Card>
          <Card title="Protection level" subtitle={cfg.config ? (cfg.config.security.enabled ? `Sensitivity: ${cfg.config.security.sensitivity}` : "Disabled") : ""}>
            <div className="small faint">{cfg.config && SENS.find((s) => s.value === cfg.config!.security.sensitivity)?.desc}</div>
          </Card>
        </div>
        <div className="grid g3">
          <Card title="Events · 30 days"><BarList items={(q.data?.byType ?? []).map((t) => ({ label: t.type.replace(/_/g, " "), value: Number(t.n) }))} /></Card>
          <Card className="span2" title="Recent events">{!q.data ? <Skeleton h={160} /> : !q.data.events.length ? <Empty title="No security events" /> : q.data.events.slice(0, 25).map((e) => <div key={e.id} className="list-item" style={{ cursor: "pointer" }} onClick={() => setDetail(e)}><Chip tone={sev(e.severity)}>{e.severity}</Chip><div className="grow small">{e.summary}{!!e.details?.review && <Chip>{String((e.details.review as {verdict?:string}).verdict)}</Chip>}<div className="faint">{e.type}{e.actionTaken ? ` · ${e.actionTaken}` : ""}</div></div><span className="small faint nowrap">{timeAgo(e.createdAt)}</span></div>)}</Card>
        </div>
      </div>
      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail?.type.replace(/_/g, " ") ?? ""} wide>{detail && <div className="stack"><div>{detail.summary}</div><div className="small faint">{fmtDate(detail.createdAt)} · action: {detail.actionTaken ?? "none"}</div>{can("admin") && <>
          <b>Review incident</b>
          <div className="row wrap">{["confirmed","false positive","needs review"].map(verdict =>
            <Button key={verdict} disabled={busy} onClick={async()=>{
              setBusy(true);
              try {
                await api(`/api/guilds/${guildId}/security/review`,{body:{id:detail.id,verdict}});
                toast("Review saved"); setDetail(null); void q.reload();
              } catch(e){ toast((e as Error).message,true); } finally { setBusy(false); }
            }}>{verdict}</Button>)}</div>
          <span className="small muted">Reviews leave moderation actions in place. Check the audit log before restoring access.</span>
        </>}{detail.details && <pre className="card flat small" style={{ whiteSpace: "pre-wrap", margin: 0 }}>{JSON.stringify(detail.details, null, 2)}</pre>}</div>}</Modal>
    </>
  );
}

export function Protection({ c, cfg }: { c: GuildConfig; cfg: ReturnType<typeof useGuildConfig> }) {
  const s = c.security;
  const confirm = useConfirm();
  const set = (p: Partial<GuildConfig["security"]>) => cfg.update("security", p);
  return (
    <div className="stack" style={{ gap: 16 }}>
      <Card accent>
        <ToggleRow title="Security engine" description="Join-spike detection, suspicious accounts, raid mode and anti-nuke." checked={s.enabled} onChange={(v) => set({ enabled: v })} />
        <div className="mt"><div className="field-label mb">How aggressively should MOTH protect this server?</div><Seg value={s.sensitivity} onChange={(v) => set({ sensitivity: v })} options={SENS.map((x) => ({ value: x.value, label: x.label }))} crimson /><div className="small faint mt">{SENS.find((x) => x.value === s.sensitivity)?.desc}</div></div>
      </Card>
      <div className="grid g2">
        <Card title="Join-spike detection" subtitle="Base thresholds — scaled by sensitivity">
          <div className="grid g2"><Field label="Joins"><NumberInput value={s.joinSpike.joins} min={3} max={500} onChange={(v) => set({ joinSpike: { ...s.joinSpike, joins: v } })} /></Field><Field label="Within seconds"><NumberInput value={s.joinSpike.perSeconds} min={5} max={600} onChange={(v) => set({ joinSpike: { ...s.joinSpike, perSeconds: v } })} /></Field></div>
          <div className="grid g2 mt">
            <Field label="Raid response"><Select value={s.raidAction} onChange={(v) => set({ raidAction: v as typeof s.raidAction })} options={[{ value: "alert", label: "Gentle (recommended): alert staff, raise verification, quarantine only suspicious joiners" }, { value: "lockdown", label: "Strict: lock down the whole server" }, { value: "kick-new", label: "Kick new joiners" }, { value: "ban-new", label: "Ban new joiners" }]} /></Field>
            <Field label="Raid mode lasts (minutes)"><NumberInput value={s.raidModeMinutes} min={1} max={1440} onChange={(v) => set({ raidModeMinutes: v })} /></Field>
          </div>
          <ToggleRow title="Automatic recovery" description="End raid mode and restore permissions once joins return to normal." checked={s.autoRecover} onChange={(v) => set({ autoRecover: v })} />
          <ToggleRow title="Raise verification level during raids" checked={s.raiseVerificationOnRaid} onChange={(v) => set({ raiseVerificationOnRaid: v })} />
        </Card>
        <Card title="Suspicious accounts" subtitle="Scored on account age, avatar, name patterns and Discord spam flags. Every decision is explained in the security log.">
          <div className="grid g2"><Field label="Minimum account age (days)"><NumberInput value={s.minAccountAgeDays} min={0} max={365} onChange={(v) => set({ minAccountAgeDays: v })} /></Field>
            <Field label="Action"><Select value={s.suspiciousAction} onChange={(v) => set({ suspiciousAction: v as typeof s.suspiciousAction })} options={[{ value: "none", label: "Ignore" }, { value: "flag", label: "Flag to security log" }, { value: "timeout", label: "Timeout 1h" }, { value: "kick", label: "Kick" }, { value: "ban", label: "Ban" }]} /></Field></div>
          <Field label="Trusted roles" hint="Members with these roles are never flagged."><RoleMulti value={s.trustedRoleIds} onChange={(v) => set({ trustedRoleIds: v })} /></Field>
        </Card>
        <Card title="Anti-nuke" subtitle="Stops a compromised staff account from mass-deleting the server. Offending roles are stripped automatically.">
          <ToggleRow title="Enable anti-nuke" checked={s.antiNuke.enabled} onChange={(v) => set({ antiNuke: { ...s.antiNuke, enabled: v } })} />
          <div className="grid g2 mt"><Field label="Max channel deletes"><NumberInput value={s.antiNuke.maxChannelDeletes} min={1} max={50} onChange={(v) => set({ antiNuke: { ...s.antiNuke, maxChannelDeletes: v } })} /></Field><Field label="Max role deletes"><NumberInput value={s.antiNuke.maxRoleDeletes} min={1} max={50} onChange={(v) => set({ antiNuke: { ...s.antiNuke, maxRoleDeletes: v } })} /></Field><Field label="Max bans"><NumberInput value={s.antiNuke.maxBans} min={1} max={100} onChange={(v) => set({ antiNuke: { ...s.antiNuke, maxBans: v } })} /></Field><Field label="Within seconds"><NumberInput value={s.antiNuke.perSeconds} min={5} max={600} onChange={(v) => set({ antiNuke: { ...s.antiNuke, perSeconds: v } })} /></Field></div>
        </Card>
        <Card title="Alerts & scope">
          <div className="stack"><Field label="Security log channel"><ChannelSelect value={c.general.securityLogChannelId} onChange={(v) => cfg.update("general", { securityLogChannelId: v })} /></Field>
            <Field label="Ping these roles on incidents"><RoleMulti value={s.alertRoleIds} onChange={(v) => set({ alertRoleIds: v })} /></Field>
            <Field label="Lockdown channels" hint="Empty = all public channels"><ChannelMulti value={s.lockdownChannelIds} onChange={(v) => set({ lockdownChannelIds: v })} /></Field></div>
        </Card>
        <Card title="Verification" subtitle="Nobody sees any channel except #verify until they verify.">
          {c.verification.required
            ? <div className="row" style={{ gap: 10 }}><Chip tone="ok">✓ Required for everyone</Chip><span className="small muted">MOTH sets it up, locks every new channel straight away and rebuilds #verify or the Verified role if they're deleted. Auto-roles are given after verifying.</span></div>
            : <div className="row" style={{ gap: 10 }}><Chip tone="crim">Not required</Chip><span className="small muted">Members can reach channels without verifying.</span><Button size="sm" variant="primary" onClick={() => cfg.update("verification", { required: true, enabled: true })}>Require it</Button></div>}
          <div className="grid g2 mt"><Field label="Mode"><Select value={c.verification.mode} onChange={(v) => cfg.update("verification", { mode: v as "button" })} options={[{ value: "button", label: "Button" }, { value: "captcha", label: "Captcha (maths question)" }, { value: "oauth", label: "Verify with Discord (backs members up)" }]} /></Field><Field label="Channel"><ChannelSelect value={c.verification.channelId} onChange={(v) => cfg.update("verification", { channelId: v })} /></Field></div>
          <VerifyRoles c={c} cfg={cfg} />
          {c.verification.required && <details className="mt"><summary className="small faint" style={{ cursor: "pointer" }}>Advanced</summary>
            <div className="small muted mt">Turning this off lets new members — and raid bots — into every channel the moment they join, and they won't be backed up.</div>
            <Button size="sm" variant="ghost" className="mt" onClick={async () => { if (await confirm({ title: "Stop requiring verification?", danger: true, confirm: "Stop requiring it", typeToConfirm: "unlock", body: "Channels stay locked as they are, but MOTH stops enforcing the gate and new channels won't be locked. You'd need to open channels to @everyone yourself." })) cfg.update("verification", { required: false }); }}>Stop requiring verification</Button>
          </details>}
        </Card>
        <Card title="🎣 Scams & impersonation" subtitle="Phishing links are caught with a daily-updated public list of scam sites plus look-alike detection (dlscord.gift, steamcommunlty…).">
          <ToggleRow title="Scam link radar" checked={s.scam.enabled} onChange={(v) => set({ scam: { ...s.scam, enabled: v } })} />
          <div className="grid g2 mt"><Field label="When a scam is posted"><Select value={s.scam.action} onChange={(v) => set({ scam: { ...s.scam, action: v as "timeout" } })} options={[{ value: "delete", label: "Delete it" }, { value: "timeout", label: "Delete + timeout (recommended)" }, { value: "kick", label: "Delete + kick" }, { value: "ban", label: "Delete + ban" }]} /></Field>
            <Field label="Timeout (minutes)"><NumberInput value={s.scam.timeoutMinutes} min={1} max={40320} onChange={(v) => set({ scam: { ...s.scam, timeoutMinutes: v } })} /></Field></div>
          <ToggleRow title="Warn about known scammers" description="Flags people caught posting scams in your other servers on this MOTH" checked={s.scam.crossServer} onChange={(v) => set({ scam: { ...s.scam, crossServer: v } })} />
          <Field label="Staff impersonation" className="mt"><Select value={s.impersonation} onChange={(v) => set({ impersonation: v as "rename" })} options={[{ value: "rename", label: "Rename them and alert staff" }, { value: "flag", label: "Only alert staff" }, { value: "off", label: "Off" }]} /></Field>
        </Card>
        <Card title="💎 Reputation" subtitle="A 0–100 trust score from account age, time here, activity and a clean record. /reputation shows it.">
          <ToggleRow title="Use reputation" checked={c.reputation.enabled} onChange={(v) => cfg.update("reputation", { enabled: v })} />
          <ToggleRow title="Trusted members skip strict filters" description="Links, caps and duplicate filters don't apply to trusted regulars" checked={c.reputation.trustedSkipFilters} onChange={(v) => cfg.update("reputation", { trustedSkipFilters: v })} />
          <ToggleRow title="New members can't post links yet" description="Until they've been around and chatted a little" checked={c.reputation.limitNewMembers} onChange={(v) => cfg.update("reputation", { limitNewMembers: v })} />
          <div className="grid g2 mt"><Field label="Trusted at score"><NumberInput value={c.reputation.trustedAt} min={40} max={100} onChange={(v) => cfg.update("reputation", { trustedAt: v })} /></Field>
            <Field label="Give trusted members a role" hint="Optional, updated daily"><RoleSelect value={c.reputation.trustedRoleId} onChange={(v) => cfg.update("reputation", { trustedRoleId: v })} placeholder="No role" /></Field></div>
        </Card>
      </div>
    </div>
  );
}

function VerifyRoles({ c, cfg }: { c: GuildConfig; cfg: ReturnType<typeof useGuildConfig> }) {
  const { guildId } = useGuild();
  const toast = useToast();
  return <>
    <div className="grid g2 mt"><Field label="Verified role"><RoleSelect value={c.verification.verifiedRoleId} onChange={(v) => cfg.update("verification", { verifiedRoleId: v })} /></Field><Field label="Unverified role (optional)"><RoleSelect value={c.verification.unverifiedRoleId} onChange={(v) => cfg.update("verification", { unverifiedRoleId: v })} /></Field></div>
    <div className="mt"><Button size="sm" onClick={async () => { try { await api(`/api/guilds/${guildId}/verification/publish`, { body: {} }); toast("Verification panel posted"); } catch (e) { toast((e as Error).message, true); } }}>Post verification panel</Button></div>
  </>;
}
