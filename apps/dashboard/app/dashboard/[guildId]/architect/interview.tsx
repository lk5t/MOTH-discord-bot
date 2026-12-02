"use client";
import { useState } from "react";
import { Button, Chip, Input, Progress, Textarea } from "@/components/ui";
import { I } from "@/components/icons";

/**
 * The Architect walks you through a few questions — you answer in your own
 * words, with examples to show what helps — then shows the prompt it built
 * from your answers so you can tweak it before designing.
 */

type Q = { key: string; q: string; help: string; examples: string[]; long?: boolean; optional?: boolean; frame: (a: string) => string };

const QUESTIONS: Q[] = [
  { key: "what", q: "What is the Discord for?", help: "The kind of community — this decides the whole layout.", examples: ["an online shop selling game accounts", "a Minecraft survival server", "a FiveM roleplay city", "a study group for uni students"], frame: (a) => `A Discord server for ${a.replace(/^(a|an|it'?s|it is)\s+/i, (m) => m.toLowerCase().startsWith("it") ? "" : m)}.` },
  { key: "about", q: "Tell me more about it", help: "What people do there, what you sell or play, who it's for.", examples: ["we deliver instantly and have lots of repeat customers", "towns, a player economy and weekly events", "mostly 16–25 year olds from Europe"], long: true, optional: true, frame: (a) => `About: ${a}.` },
  { key: "name", q: "What should it be called?", help: "Leave empty to keep the current name. A new name only applies if you tick it in the preview.", examples: ["Nova Market", "Blockville SMP"], optional: true, frame: (a) => `Server called "${a.replace(/"/g, "")}".` },
  { key: "tickets", q: "What do members need help with?", help: "Each becomes its own ticket button with the right questions.", examples: ["buying, orders that didn't arrive, refunds", "player reports, ban appeals and store purchases", "bug reports and billing"], optional: true, frame: (a) => `Tickets for ${a}.` },
  { key: "want", q: "Any channels, roles or features you definitely want?", help: "Be specific — MOTH checks every one of these is in the design.", examples: ["a #vouches channel and a Customer role", "giveaways, a clips channel and staff applications", "a VIP lounge for boosters"], long: true, optional: true, frame: (a) => `It must have: ${a}.` },
  { key: "avoid", q: "Anything it should NOT have?", help: "Leave out whatever you don't want.", examples: ["no voice channels", "no memes or leveling", "no emojis in channel names"], optional: true, frame: (a) => `${a.replace(/^no\s+/i, "").split(/\s*(?:,|\bor\b|\band\b|\bnor\b)\s*(?:no\s+)?/i).filter(Boolean).map((x) => `no ${x}`).join(", ").replace(/^n/, "N")}.` },
  { key: "vibe", q: "What's the vibe?", help: "Sets the tone of rules, welcome messages and channel names.", examples: ["professional and clean", "friendly and chill", "fun and chaotic"], optional: true, frame: (a) => `Vibe: ${a}.` },
];

export interface InterviewResult { prompt: string; icon: string }

async function shrink(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const c = document.createElement("canvas"); c.width = c.height = 512;
  const s = Math.min(img.width, img.height);
  c.getContext("2d")!.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 512, 512);
  return c.toDataURL("image/png");
}

export function Interview({ serverName, redesign, busy, onDone, onFreeform }: { serverName: string; redesign: boolean; busy: boolean; onDone: (r: InterviewResult) => void; onFreeform: () => void }) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [prompt, setPrompt] = useState("");
  const [icon, setIcon] = useState("generate");
  const [iconError, setIconError] = useState("");
  const total = QUESTIONS.length + 2; // + icon + review
  const build = () => QUESTIONS.map((q) => { const a = (answers[q.key] ?? "").trim().replace(/[.!]+$/, ""); return a ? q.frame(a) : ""; }).filter(Boolean).join(" ");
  const next = () => { if (step === QUESTIONS.length) setPrompt(build()); setStep(step + 1); };

  let title: string, body: React.ReactNode, ok = true;
  if (step < QUESTIONS.length) {
    const q = QUESTIONS[step];
    const val = answers[q.key] ?? "";
    const set = (v: string) => setAnswers({ ...answers, [q.key]: v });
    ok = !!q.optional || val.trim().length > 2;
    title = q.q;
    const field = q.long
      ? <Textarea key={q.key} rows={3} value={val} onChange={(e) => set(e.target.value)} placeholder={`e.g. ${q.examples[0]}`} autoFocus />
      : <Input key={q.key} value={val} onChange={(e) => set(e.target.value)} placeholder={q.key === "name" && serverName ? `Keep “${serverName}”` : `e.g. ${q.examples[0]}`} autoFocus onKeyDown={(e) => { if (e.key === "Enter" && ok) next(); }} />;
    body = <>
      <div className="small muted" style={{ marginBottom: 10 }}>{q.help}</div>
      {field}
      <div className="small faint mt">For example: {q.examples.map((x, i) => <span key={x}>{i ? " · " : ""}<i>“{x}”</i></span>)}</div>
    </>;
  } else if (step === QUESTIONS.length) {
    title = "Server icon";
    body = <>
      <div className="small muted" style={{ marginBottom: 10 }}>Nothing changes until you tick “Set the server icon” in the preview and apply.</div>
      <div className="row wrap" style={{ gap: 6 }}>
        <button type="button" className={`chip ${icon === "generate" ? "crim" : ""}`} onClick={() => setIcon("generate")}>✨ Make one for me</button>
        <button type="button" className={`chip ${icon === "keep" ? "crim" : ""}`} onClick={() => setIcon("keep")}>Keep the current one</button>
        <label className={`chip ${icon.startsWith("data:") ? "crim" : ""}`} style={{ cursor: "pointer" }}>⬆️ Upload my own
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; setIconError(""); try { setIcon(await shrink(f)); } catch { setIconError("Couldn't read that image."); } }} /></label>
      </div>
      {icon.startsWith("data:") && <img src={icon} alt="" width={72} height={72} className="mt" style={{ borderRadius: 18 }} />}
      {iconError && <div className="small mt" style={{ color: "#ff6b85" }}>{iconError}</div>}
    </>;
  } else {
    title = "Here's your prompt";
    ok = prompt.trim().length > 10;
    body = <>
      <div className="small muted" style={{ marginBottom: 10 }}>Built from your answers — change anything you like, then design.</div>
      <Textarea rows={6} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
    </>;
  }
  const last = step === total - 1;
  return <div className="stack" style={{ gap: 14 }}>
    <div className="row between small"><span className="faint">Step {step + 1} of {total}</span><button type="button" onClick={onFreeform} style={{ background: "none", border: 0, color: "var(--text-2)", cursor: "pointer" }}>Skip — I&apos;ll write the prompt myself →</button></div>
    <Progress value={((step + 1) / total) * 100} />
    <h3 style={{ margin: "4px 0 0" }}>{title}</h3>
    <div>{body}</div>
    <div className="row between mt">
      <Button variant="ghost" onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0 || busy}>Back</Button>
      <div className="row">
        {redesign && step === 0 && <Chip tone="info">Existing channels that fit are kept</Chip>}
        {last ? <Button variant="primary" loading={busy} disabled={!ok} onClick={() => onDone({ prompt: prompt.trim().slice(0, 3900), icon })} icon={<I.sparkles />}>Design my server</Button>
          : <Button variant="primary" disabled={!ok} onClick={next}>{step < QUESTIONS.length && QUESTIONS[step].optional && !(answers[QUESTIONS[step].key] ?? "").trim() ? "Skip" : "Next"}</Button>}
      </div>
    </div>
  </div>;
}
