import { AttachmentBuilder } from "discord.js";
import { createCanvas, loadImage, type SKRSContext2D } from "@napi-rs/canvas";

/** PNG cards for /rank and welcomes. Rendered on demand (a few ms each). */

const FONT = "DejaVu Sans, Liberation Sans, sans-serif";

function rounded(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
async function avatar(ctx: SKRSContext2D, url: string, x: number, y: number, size: number, ring: string) {
  try {
    const img = await loadImage(Buffer.from(await (await fetch(url, { signal: AbortSignal.timeout(5000) })).arrayBuffer()));
    ctx.save(); ctx.beginPath(); ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(img, x, y, size, size); ctx.restore();
  } catch { ctx.fillStyle = "#2a2a2e"; ctx.beginPath(); ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2); ctx.fill(); }
  ctx.strokeStyle = ring; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(x + size / 2, y + size / 2, size / 2 + 2, 0, Math.PI * 2); ctx.stroke();
}
function fit(ctx: SKRSContext2D, text: string, max: number, size: number, weight = "bold") {
  let s = size; ctx.font = `${weight} ${s}px ${FONT}`;
  while (ctx.measureText(text).width > max && s > 14) { s -= 2; ctx.font = `${weight} ${s}px ${FONT}`; }
  return text;
}
function background(ctx: SKRSContext2D, w: number, h: number, accent: string) {
  const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, "#141416"); g.addColorStop(1, "#0b0b0c");
  ctx.fillStyle = g; rounded(ctx, 0, 0, w, h, 28); ctx.fill();
  const glow = ctx.createRadialGradient(w * 0.15, h * 0.5, 10, w * 0.15, h * 0.5, h * 1.2); glow.addColorStop(0, `${accent}55`); glow.addColorStop(1, `${accent}00`);
  ctx.fillStyle = glow; rounded(ctx, 0, 0, w, h, 28); ctx.fill();
  ctx.strokeStyle = `${accent}88`; ctx.lineWidth = 2; rounded(ctx, 1, 1, w - 2, h - 2, 27); ctx.stroke();
}

export async function rankCard(o: { name: string; avatarUrl: string; level: number; rank: number; current: number; needed: number; totalXp: number; accent: string }): Promise<AttachmentBuilder> {
  const W = 934, H = 282;
  const c = createCanvas(W, H); const ctx = c.getContext("2d");
  background(ctx, W, H, o.accent);
  await avatar(ctx, o.avatarUrl, 46, 56, 170, o.accent);
  ctx.fillStyle = "#f4f4f5"; ctx.fillText(fit(ctx, o.name, 430, 40), 260, 110);
  ctx.textAlign = "right";
  ctx.font = `bold 22px ${FONT}`; ctx.fillStyle = "#a1a1aa"; ctx.fillText("RANK", 735, 72); ctx.fillText("LEVEL", 860, 72);
  ctx.font = `bold 46px ${FONT}`; ctx.fillStyle = "#f4f4f5"; ctx.fillText(`#${o.rank}`, 735, 120); ctx.fillStyle = o.accent; ctx.fillText(String(o.level), 888, 120);
  ctx.textAlign = "left";
  const x = 260, y = 168, bw = 628, bh = 36, pct = Math.max(0, Math.min(1, o.current / Math.max(1, o.needed)));
  ctx.fillStyle = "#27272a"; rounded(ctx, x, y, bw, bh, bh / 2); ctx.fill();
  if (pct > 0) { const g = ctx.createLinearGradient(x, 0, x + bw, 0); g.addColorStop(0, o.accent); g.addColorStop(1, "#ff5a7a"); ctx.fillStyle = g; rounded(ctx, x, y, Math.max(bh, bw * pct), bh, bh / 2); ctx.fill(); }
  ctx.font = `20px ${FONT}`; ctx.fillStyle = "#d4d4d8"; ctx.fillText(`${o.current.toLocaleString()} / ${o.needed.toLocaleString()} XP`, x, y + bh + 32);
  ctx.textAlign = "right"; ctx.fillStyle = "#a1a1aa"; ctx.fillText(`${o.totalXp.toLocaleString()} total`, x + bw, y + bh + 32);
  return new AttachmentBuilder(await c.encode("png"), { name: "rank.png" });
}

export async function welcomeCard(o: { name: string; avatarUrl: string; title: string; memberNumber: number; accent: string }): Promise<AttachmentBuilder> {
  const W = 1024, H = 420;
  const c = createCanvas(W, H); const ctx = c.getContext("2d");
  background(ctx, W, H, o.accent);
  await avatar(ctx, o.avatarUrl, W / 2 - 90, 44, 180, o.accent);
  ctx.textAlign = "center"; ctx.fillStyle = "#f4f4f5";
  ctx.fillText(fit(ctx, o.title, 900, 44), W / 2, 290);
  ctx.fillStyle = o.accent; ctx.fillText(fit(ctx, o.name, 900, 36), W / 2, 340);
  ctx.font = `22px ${FONT}`; ctx.fillStyle = "#a1a1aa"; ctx.fillText(`Member #${o.memberNumber.toLocaleString()}`, W / 2, 382);
  return new AttachmentBuilder(await c.encode("png"), { name: "welcome.png" });
}
