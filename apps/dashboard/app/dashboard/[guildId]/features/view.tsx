"use client";
import Link from "next/link";
import { useState } from "react";
import { FEATURES, FEATURE_CATEGORIES, type FeatureDef } from "@moth/core/shared";
import { useGuild, useGuildConfig } from "@/components/guild";
import { api } from "@/components/hooks";
import { Button, Chip, Input, Modal, PageHead, Skeleton, Switch, useToast } from "@/components/ui";
import { FEATURE_PANELS } from "./panels";

type Result = { on: boolean; items: { action: string; name: string }[]; notes: string[]; errors: string[] };

/** Every feature as one switch. Turning one on creates whatever it needs. */
export function FeaturesView() {
  const { guildId, refreshDiscord } = useGuild();
  const cfg = useGuildConfig();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [override, setOverride] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState("");
  const [panel, setPanel] = useState<FeatureDef | null>(null);
  const isOn = (f: FeatureDef) => override[f.key] ?? (cfg.config ? f.isOn(cfg.config) : false);
  const [category,setCategory]=useState("");
  const [status,setStatus]=useState("All");
  const query=filter.trim().toLowerCase();
  const shown=FEATURES.filter(f=>(!category || f.category===category)
    && (status==="All" || isOn(f)===(status==="Enabled"))
    && `${f.category} ${f.name} ${f.description}`.toLowerCase().includes(query));
  const onCount = cfg.config ? FEATURES.filter((f) => isOn(f)).length : 0;

  async function flip(f: FeatureDef, on: boolean) {
    setBusy(f.key); setOverride({ ...override, [f.key]: on });
    try {
      const r = await api<Result>(`/api/guilds/${guildId}/features/${f.key}`, { body: { on } });
      const created = r.items.filter((i) => i.action === "create").map((i) => i.name);
      toast(on ? `${f.name} is on${created.length ? ` — created ${created.join(", ")}` : ""}` : `${f.name} is off`);
      if (r.errors.length) toast(r.errors.join(" · "), true);
      setOverride((o) => ({ ...o, [f.key]: r.on }));
      if (created.length) refreshDiscord();
    } catch (e) { setOverride((o) => { const n = { ...o }; delete n[f.key]; return n; }); toast((e as Error).message, true); }
    finally { setBusy(null); }
  }

  return (
    <>
      <PageHead title="Features" description="Choose what runs on this server. Changes apply immediately." />
      <div className="feature-filters mb">
        <Input type="search" aria-label="Search features" placeholder="Search features…" value={filter} onChange={e=>setFilter(e.target.value)} />
        <select className="input" aria-label="Feature category" value={category} onChange={e=>setCategory(e.target.value)}>
          <option value="">All categories</option>
          {FEATURE_CATEGORIES.map(c=><option key={c}>{c}</option>)}
        </select>
        <div className="filter-mode" role="group" aria-label="Feature status">
          {["All","Enabled","Disabled"].map((s,i)=><button key={s} aria-pressed={status===s} onClick={()=>setStatus(s)}>
            {s} {cfg.config && <span>{[FEATURES.length,onCount,FEATURES.length-onCount][i]}</span>}
          </button>)}
        </div>
      </div>
      {cfg.config && <div className="small muted mb" role="status">{shown.length} of {FEATURES.length} features
        {(category || filter || status!=="All") && <button className="btn ghost sm" onClick={()=>{setCategory("");setFilter("");setStatus("All")}}>Clear filters</button>}
      </div>}
      {cfg.error && <p role="alert">{cfg.error}</p>}
      {!cfg.config ? (cfg.loading && <Skeleton h={400} />) : FEATURE_CATEGORIES.map((cat) => {
        const list = shown.filter((f) => f.category === cat);
        if (!list.length) return null;
        return <section key={cat} className="mb">
          <div className="field-label" style={{ marginBottom: 10 }}>{cat}</div>
          <div className="grid feature-grid">{list.map((f) => {
            const on = isOn(f);
            return <div key={f.key} className="card" style={{ borderColor: on ? "var(--crimson-dim, #5a1020)" : undefined, display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="row between" style={{ alignItems: "flex-start" }}>
                <div className="row" style={{ alignItems: "flex-start" }}><span style={{ fontSize: 24, lineHeight: 1 }}>{f.icon}</span><div><b>{f.name}</b><div className="small muted" style={{ marginTop: 4 }}>{f.description}</div></div></div>
                {f.toggle !== false && <Switch checked={on} disabled={busy !== null} onChange={(v) => flip(f, v)} label={f.name} />}
              </div>
              <div className="row between small" style={{ marginTop: "auto" }}>
                <span className="faint">{busy === f.key ? (on ? "Setting up…" : "Turning off…") : f.toggle === false ? (on ? "In use" : "Not used yet") : on ? (f.hint ?? "On") : f.packs?.length ? "Sets itself up when switched on" : "Off"}</span>
                {FEATURE_PANELS[f.key] ? <Button size="sm" variant="ghost" onClick={() => setPanel(f)}>Customise</Button>
                  : f.settings !== "features" ? <Link className="small" href={`/dashboard/${guildId}/${f.settings}`} style={{ color: "var(--text-2)" }}>Settings →</Link> : null}
              </div>
            </div>;
          })}</div>
        </section>;
      })}
      <Modal open={!!panel} onClose={() => setPanel(null)} wide title={panel ? <span>{panel.icon} {panel.name}</span> : ""}>
        {panel && <div className="stack"><div className="small muted">{panel.description}</div>{FEATURE_PANELS[panel.key]?.()}</div>}
      </Modal>
    </>
  );
}
