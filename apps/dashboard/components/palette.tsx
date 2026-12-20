"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { FEATURES } from "@moth/core/shared";
import { AREAS } from "./areas";
import { api, useApi } from "./hooks";
import { I } from "./icons";
import { useToast } from "./ui";

type Item = { id: string; group: string; label: string; hint?: string; icon?: string; run: () => void | Promise<void>; keywords?: string };

/** ⌘K / Ctrl+K: jump anywhere, flip any feature, run common actions. */
export function CommandPalette({ guildId, allowed, open, onClose }: { guildId: string; allowed: Set<string>; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const cfg = useApi<{ config: Parameters<(typeof FEATURES)[number]["isOn"]>[0] }>(open && allowed.has("features") ? `/api/guilds/${guildId}/config` : null);
  useEffect(() => { if (open) { setQ(""); setHi(0); setTimeout(() => input.current?.focus(), 10); } }, [open]);

  const items = useMemo<Item[]>(() => {
    const go = (page: string) => () => { router.push(`/dashboard/${guildId}/${page === "overview" ? "" : page}`); onClose(); };
    const out: Item[] = [];
    for (const a of AREAS) for (const p of a.pages) if (allowed.has(p.key)) out.push({ id: `p:${p.key}`, group: "Go to", label: p.label, hint: a.label, run: go(p.key), keywords: `${a.label} ${p.keywords ?? ""}` });
    if (allowed.has("features") && cfg.data) {
      for (const f of FEATURES) {
        const on = f.isOn(cfg.data.config);
        out.push({
          id: `f:${f.key}`, group: "Features", icon: f.icon, label: `${on ? "Turn off" : "Turn on"} ${f.name}`, hint: on ? "on" : "off", keywords: f.description,
          run: async () => {
            onClose(); toast(`${on ? "Turning off" : "Setting up"} ${f.name}…`);
            try { await api(`/api/guilds/${guildId}/features/${f.key}`, { body: { on: !on } }); toast(`${f.name} is ${on ? "off" : "on"}`); void cfg.reload(); }
            catch (e) { toast((e as Error).message, true); }
          },
        });
      }
    }
    if (allowed.has("setup")) out.push({ id: "a:autopilot", group: "Actions", icon: "🤖", label: "Run Autopilot now", hint: "organise & repair", run: async () => { onClose(); try { const r = await api<{ actions: string[] }>(`/api/guilds/${guildId}/autopilot/run`, { body: {} }); toast(r.actions.length ? `Autopilot made ${r.actions.length} fix(es)` : "Everything already in order"); } catch (e) { toast((e as Error).message, true); } } });
    if (allowed.has("settings")) out.push({ id: "a:backup", group: "Actions", icon: "💾", label: "Back up the server now", run: async () => { onClose(); try { await api(`/api/guilds/${guildId}/backups`, { body: { label: "Manual backup" } }); toast("Backup created"); } catch (e) { toast((e as Error).message, true); } } });
    if (allowed.has("bot")) out.push({ id: "a:follow", group: "Actions", icon: "🎮", label: "Follow a game's updates", run: go("bot") });
    if (allowed.has("architect")) out.push({ id: "a:arch", group: "Actions", icon: "✨", label: "Redesign the server with AI", run: go("architect") });
    out.push({ id: "a:servers", group: "Actions", icon: "🔀", label: "Switch server", run: () => { router.push("/dashboard"); onClose(); } });
    return out;
  }, [allowed, cfg.data, guildId, router, onClose, toast, cfg]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return items.filter((i) => i.group !== "Features");
    const words = t.split(/\s+/);
    return items.filter((i) => words.every((w) => `${i.label} ${i.hint ?? ""} ${i.keywords ?? ""}`.toLowerCase().includes(w))).slice(0, 20);
  }, [items, q]);
  useEffect(() => setHi(0), [q]);
  useEffect(()=>{
    if (open) document.querySelector(".palette-item.hi")?.scrollIntoView({block:"nearest"});
  },[hi,open,q]);

  if (!open) return null;
  let lastGroup = "";
  return (
    <div className="palette-back" onMouseDown={onClose}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Search">
        <div className="palette-input"><I.search /><input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pages, features and actions…"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.max(0, Math.min(shown.length - 1, h + 1))); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
            else if (e.key === "Enter" && shown[hi]) { e.preventDefault(); void shown[hi].run(); }
            else if (e.key === "Escape") onClose();
          }} /><span className="kbd">esc</span></div>
        <div className="palette-list">
          {!shown.length && <div className="empty small">Nothing matches “{q}”.</div>}
          {shown.map((it, n) => {
            const head = it.group !== lastGroup ? (lastGroup = it.group) : null;
            return <div key={it.id}>
              {head && <div className="palette-group">{head}</div>}
              <button type="button" className={`palette-item ${n === hi ? "hi" : ""}`} onMouseEnter={() => setHi(n)} onClick={() => void it.run()}>
                <span className="palette-icon">{it.icon ?? "→"}</span><span className="grow">{it.label}</span>{it.hint && <span className="faint small">{it.hint}</span>}
              </button>
            </div>;
          })}
        </div>
      </div>
    </div>
  );
}
