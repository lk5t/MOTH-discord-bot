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
/** No emoji font on servers — drop emoji rather than drawing empty boxes. */
const noEmoji = (t: string) => t.replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u200d\ufe0f]/gu, "").replace(/\s{2,}/g, " ").trim() || t;
function fit(ctx: SKRSContext2D, raw: string, max: number, size: number, weight = "bold") {
  const text = noEmoji(raw);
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

/** Card colour: the cards' own accent if changed, otherwise the server's brand colour. */
export const cardAccent = (cfg: { cards: { accentColor: string }; general: { accentColor: string } }) =>
  cfg.cards.accentColor.toUpperCase() !== "#DC143C" ? cfg.cards.accentColor : /^#[0-9a-f]{6}$/i.test(cfg.general.accentColor) ? cfg.general.accentColor : "#DC143C";

export async function levelUpCard(o: { name: string; avatarUrl: string; level: number; accent: string }): Promise<AttachmentBuilder> {
  const W = 800, H = 200;
  const c = createCanvas(W, H); const ctx = c.getContext("2d");
  background(ctx, W, H, o.accent);
  await avatar(ctx, o.avatarUrl, 40, 30, 140, o.accent);
  ctx.font = `bold 22px ${FONT}`; ctx.fillStyle = o.accent; ctx.fillText("LEVEL UP!", 215, 70);
  ctx.fillStyle = "#f4f4f5"; ctx.fillText(fit(ctx, o.name, 380, 36), 215, 115);
  ctx.font = `20px ${FONT}`; ctx.fillStyle = "#a1a1aa"; ctx.fillText(`reached level`, 215, 150);
  ctx.textAlign = "right"; ctx.font = `bold 84px ${FONT}`; ctx.fillStyle = o.accent; ctx.fillText(String(o.level), W - 44, 135);
  return new AttachmentBuilder(await c.encode("png"), { name: "levelup.png" });
}

export async function leaderboardCard(o: { title: string; rows: { name: string; avatarUrl: string; value: string; sub?: string }[]; accent: string }): Promise<AttachmentBuilder> {
  const rows = o.rows.slice(0, 10);
  const W = 900, rowH = 74, H = 110 + rows.length * rowH + 20;
  const c = createCanvas(W, H); const ctx = c.getContext("2d");
  background(ctx, W, H, o.accent);
  ctx.fillStyle = "#f4f4f5"; ctx.fillText(fit(ctx, o.title, W - 80, 34), 40, 66);
  const medals = ["#f5c542", "#c0c6cf", "#cd7f32"];
  for (const [n, r] of rows.entries()) {
    const y = 100 + n * rowH;
    ctx.fillStyle = n % 2 ? "#ffffff06" : "#ffffff0c"; rounded(ctx, 28, y, W - 56, rowH - 10, 14); ctx.fill();
    ctx.font = `bold 26px ${FONT}`; ctx.fillStyle = medals[n] ?? "#71717a"; ctx.textAlign = "center"; ctx.fillText(String(n + 1), 66, y + 42); ctx.textAlign = "left";
    await avatar(ctx, r.avatarUrl, 100, y + 8, 48, medals[n] ?? "#3f3f46");
    ctx.fillStyle = "#f4f4f5"; ctx.fillText(fit(ctx, r.name, 420, 24), 166, y + 36);
    if (r.sub) { ctx.font = `16px ${FONT}`; ctx.fillStyle = "#a1a1aa"; ctx.fillText(r.sub, 166, y + 56); }
    ctx.textAlign = "right"; ctx.font = `bold 24px ${FONT}`; ctx.fillStyle = n < 3 ? o.accent : "#e4e4e7"; ctx.fillText(noEmoji(r.value), W - 50, y + 42); ctx.textAlign = "left";
  }
  return new AttachmentBuilder(await c.encode("png"), { name: "leaderboard.png" });
}

export async function serverCard(o: { name: string; iconUrl: string | null; members: number; online: number | null; boosts: number; tier: number; created: Date; channels: number; roles: number; accent: string }): Promise<AttachmentBuilder> {
  const W = 900, H = 300;
  const c = createCanvas(W, H); const ctx = c.getContext("2d");
  background(ctx, W, H, o.accent);
  if (o.iconUrl) await avatar(ctx, o.iconUrl, 40, 40, 110, o.accent);
  ctx.fillStyle = "#f4f4f5"; ctx.fillText(fit(ctx, o.name, 640, 40), 180, 92);
  ctx.font = `18px ${FONT}`; ctx.fillStyle = "#a1a1aa"; ctx.fillText(`Since ${o.created.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}`, 180, 124);
  const stats: [string, string][] = [["Members", o.members.toLocaleString()], ["Online", o.online != null ? o.online.toLocaleString() : "—"], ["Boosts", `${o.boosts} · L${o.tier}`], ["Channels", String(o.channels)], ["Roles", String(o.roles)]];
  stats.forEach(([label, value], n) => {
    const x = 40 + n * 166, y = 180;
    ctx.fillStyle = "#ffffff0c"; rounded(ctx, x, y, 150, 84, 14); ctx.fill();
    ctx.font = `bold 30px ${FONT}`; ctx.fillStyle = n === 0 ? o.accent : "#f4f4f5"; ctx.fillText(fit(ctx, value, 130, 30), x + 16, y + 44);
    ctx.font = `15px ${FONT}`; ctx.fillStyle = "#a1a1aa"; ctx.fillText(label.toUpperCase(), x + 16, y + 68);
  });
  return new AttachmentBuilder(await c.encode("png"), { name: "server.png" });
}

/** A clean server icon: the server's initials on a glow in the accent colour. Returns a PNG buffer. */
export function serverIcon(name: string, accent: string): Buffer {
  const S = 512;
  const c = createCanvas(S, S); const ctx = c.getContext("2d");
  const bg = ctx.createLinearGradient(0, 0, S, S); bg.addColorStop(0, "#17171a"); bg.addColorStop(1, "#0a0a0b");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, S, S);
  const glow = ctx.createRadialGradient(S * 0.5, S * 0.42, 20, S * 0.5, S * 0.5, S * 0.72); glow.addColorStop(0, `${accent}cc`); glow.addColorStop(0.55, `${accent}33`); glow.addColorStop(1, `${accent}00`);
  ctx.fillStyle = glow; ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = `${accent}`; ctx.lineWidth = 14; ctx.beginPath(); ctx.arc(S / 2, S / 2, S * 0.4, 0, Math.PI * 2); ctx.stroke();
  const words = noEmoji(name).replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean);
  const initials = (words.length >= 2 ? words[0][0] + words[1][0] : (words[0] ?? "M").slice(0, 2)).toUpperCase();
  ctx.fillStyle = "#ffffff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = `bold ${initials.length > 1 ? 190 : 240}px ${FONT}`;
  ctx.shadowColor = `${accent}`; ctx.shadowBlur = 40;
  ctx.fillText(initials, S / 2, S / 2 + 8);
  return c.toBuffer("image/png");
}
