"use client";
import { useMemo, useState } from "react";
import { ARCHETYPES } from "@moth/core/shared";
import { Button, Chip, Input, Progress, Textarea } from "@/components/ui";
import { I } from "@/components/icons";

/**
 * The Architect asks a few quick questions instead of needing one big prompt,
 * then turns the answers into a precise design request.
 */

const EXTRAS = [
  { key: "giveaways", label: "🎉 Giveaways" }, { key: "suggestions", label: "💡 Suggestions" }, { key: "events", label: "📅 Events" },
  { key: "leveling", label: "🏆 Levels & ranks" }, { key: "applications", label: "📝 Staff applications" }, { key: "media", label: "📸 Media / clips" },
  { key: "memes", label: "😂 Memes" }, { key: "partners", label: "🤝 Partnerships" }, { key: "voice", label: "🔊 Voice chat" },
];
const DEFAULT_ON = new Set(["voice", "suggestions", "media"]);
const TONES = [{ v: "professional", l: "💼 Professional" }, { v: "friendly", l: "😊 Friendly" }, { v: "playful", l: "🎈 Playful" }];

export interface InterviewResult { prompt: string; icon: string }

async function shrink(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const c = document.createElement("canvas"); c.width = c.height = 512;
  const ctx = c.getContext("2d")!;
  const s = Math.min(img.width, img.height);
  ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 512, 512);
  return c.toDataURL("image/png");
}

export function Interview({ serverName, redesign, busy, onDone, onFreeform }: { serverName: string; redesign: boolean; busy: boolean; onDone: (r: InterviewResult) => void; onFreeform: () => void }) {
  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<string>("");
  const [other, setOther] = useState("");
  const [about, setAbout] = useState("");
  const [name, setName] = useState("");
  const [tickets, setTickets] = useState<Set<string>>(new Set());
  const [customTicket, setCustomTicket] = useState("");
  const [extras, setExtras] = useState<Set<string>>(new Set(DEFAULT_ON));
  const [tone, setTone] = useState("friendly");
  const [emoji, setEmoji] = useState(true);
  const [icon, setIcon] = useState<string>("generate");
  const [iconError, setIconError] = useState("");
  const arch = ARCHETYPES.find((a) => a.key === kind);
  const ticketOptions = useMemo(() => [...new Set((arch ?? ARCHETYPES.find((a) => a.key === "community"))!.panels.flatMap((p) => p.tickets.map((t) => t.label)))], [arch]);

  const pick = (k: string) => {
    setKind(k);
    const a = ARCHETYPES.find((x) => x.key === k);
    if (a) { setTickets(new Set(a.panels.flatMap((p) => p.tickets.map((t) => t.label)))); setTone(a.tone); }
  };
  const toggle = (set: Set<string>, v: string, update: (s: Set<string>) => void) => { const n = new Set(set); if (n.has(v)) n.delete(v); else n.add(v); update(n); };

  function finish() {
    const what = arch ? arch.label.toLowerCase() : other.trim() || "community";
    const clean = name.trim().replace(/"/g, "");
    const parts = [`A ${what} server${clean ? ` called "${clean}"` : ""}.`];
    if (about.trim()) parts.push(`About: ${about.trim().replace(/\.$/, "")}.`);
    const allTickets = [...tickets, ...customTicket.split(",").map((t) => t.trim()).filter(Boolean)];
    if (allTickets.length) parts.push(`Tickets for ${allTickets.join(", ")}.`); else parts.push("No tickets.");
    const on = EXTRAS.filter((e) => extras.has(e.key) && e.key !== "voice").map((e) => e.label.replace(/^\S+\s/, "").toLowerCase());
    if (on.length) parts.push(`With ${on.join(", ")}.`);
    const off = EXTRAS.filter((e) => !extras.has(e.key)).map((e) => e.key);
    if (off.length) parts.push(`No ${off.map((k) => (k === "voice" ? "voice channels" : k)).join(", no ")}.`);
    parts.push(`${tone[0].toUpperCase()}${tone.slice(1)} tone.`);
    if (!emoji) parts.push("No emojis.");
    onDone({ prompt: parts.join(" ").slice(0, 3900), icon });
  }

  const steps = [
    { title: "What's the server for?", ok: !!kind && (kind !== "other" || other.trim().length > 2), body: <>
      <div className="row wrap" style={{ gap: 6 }}>{ARCHETYPES.map((a) => <button type="button" key={a.key} className={`chip ${kind === a.key ? "crim" : ""}`} onClick={() => pick(a.key)}>{a.label}</button>)}
        <button type="button" className={`chip ${kind === "other" ? "crim" : ""}`} onClick={() => setKind("other")}>Something else</button></div>
      {kind === "other" && <Input className="mt" placeholder="e.g. a book club, a car meet group, a charity…" value={other} onChange={(e) => setOther(e.target.value)} autoFocus />}
    </> },
    { title: arch?.key === "shop" ? "What do you sell?" : arch?.key === "minecraft" || arch?.key === "fivem" || arch?.key === "gaming" ? "What's the game / server like?" : "Tell me a bit about it", ok: true, body: <>
      <Textarea rows={3} value={about} onChange={(e) => setAbout(e.target.value)} placeholder={arch?.key === "shop" ? "e.g. game accounts and boosting, delivered instantly" : "One or two sentences — what happens here, who it's for. Optional."} autoFocus />
      <div className="small faint mt">This shapes channel names, the rules, the FAQ and the welcome DM.</div>
    </> },
    { title: "What's it called?", ok: true, body: <>
      <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={serverName ? `Keep “${serverName}”` : "Server name"} autoFocus />
      <div className="small faint mt">Leave empty to keep the current name. A new name is only applied if you tick it in the preview.</div>
    </> },
    { title: "Which tickets do members need?", ok: true, body: <>
      <div className="row wrap" style={{ gap: 6 }}>{ticketOptions.map((t) => <button type="button" key={t} className={`chip ${tickets.has(t) ? "crim" : ""}`} onClick={() => toggle(tickets, t, setTickets)}>{t}</button>)}</div>
      <Input className="mt" placeholder="Others, comma-separated — e.g. Partnership request, Bug report" value={customTicket} onChange={(e) => setCustomTicket(e.target.value)} />
      <div className="small faint mt">Each gets its own button and the right questions. The AI assistant answers while staff are away.</div>
    </> },
    { title: "What else should it have?", ok: true, body: <div className="row wrap" style={{ gap: 6 }}>{EXTRAS.map((e) => <button type="button" key={e.key} className={`chip ${extras.has(e.key) ? "crim" : ""}`} onClick={() => toggle(extras, e.key, setExtras)}>{e.label}</button>)}</div> },
    { title: "What's the vibe?", ok: true, body: <>
      <div className="row wrap" style={{ gap: 6 }}>{TONES.map((t) => <button type="button" key={t.v} className={`chip ${tone === t.v ? "crim" : ""}`} onClick={() => setTone(t.v)}>{t.l}</button>)}</div>
      <div className="row wrap mt" style={{ gap: 6 }}><button type="button" className={`chip ${emoji ? "crim" : ""}`} onClick={() => setEmoji(true)}>✨ Emojis in channel names</button><button type="button" className={`chip ${!emoji ? "crim" : ""}`} onClick={() => setEmoji(false)}>Plain names</button></div>
    </> },
    { title: "Server icon", ok: true, body: <>
      <div className="row wrap" style={{ gap: 6 }}>
        <button type="button" className={`chip ${icon === "generate" ? "crim" : ""}`} onClick={() => setIcon("generate")}>✨ Make one for me</button>
        <button type="button" className={`chip ${icon === "keep" ? "crim" : ""}`} onClick={() => setIcon("keep")}>Keep the current one</button>
        <label className={`chip ${icon.startsWith("data:") ? "crim" : ""}`} style={{ cursor: "pointer" }}>⬆️ Upload my own
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; setIconError(""); try { setIcon(await shrink(f)); } catch { setIconError("Couldn't read that image."); } }} /></label>
      </div>
      {icon.startsWith("data:") && <img src={icon} alt="" width={72} height={72} className="mt" style={{ borderRadius: 18 }} />}
      {iconError && <div className="small mt" style={{ color: "#ff6b85" }}>{iconError}</div>}
      <div className="small faint mt">Nothing changes until you tick “Set the server icon” in the preview and apply.</div>
    </> },
  ];
  const s = steps[step];
  const last = step === steps.length - 1;
  return <div className="stack" style={{ gap: 14 }}>
    <div className="row between small"><span className="faint">Question {step + 1} of {steps.length}</span><button type="button" className="linkish small" onClick={onFreeform} style={{ background: "none", border: 0, color: "var(--text-2)", cursor: "pointer" }}>I'd rather describe it myself →</button></div>
    <Progress value={((step + 1) / steps.length) * 100} />
    <h3 style={{ margin: "4px 0 0" }}>{s.title}</h3>
    <div>{s.body}</div>
    <div className="row between mt">
      <Button variant="ghost" onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0 || busy}>Back</Button>
      <div className="row">
        {redesign && step === 0 && <Chip tone="info">Existing channels that fit are kept</Chip>}
        {last ? <Button variant="primary" loading={busy} disabled={!s.ok} onClick={finish} icon={<I.sparkles />}>Design my server</Button>
          : <Button variant="primary" disabled={!s.ok} onClick={() => setStep(step + 1)}>Next</Button>}
      </div>
    </div>
  </div>;
}
