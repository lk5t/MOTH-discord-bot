import { fileURLToPath } from "node:url";
import { AttachmentBuilder, type APIEmbed } from "discord.js";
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
  } catch {
    ctx.save();
    ctx.beginPath(); ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle="#312348"; ctx.fillRect(x,y,size,size);
    const art = await landscape;
    if (art) ctx.drawImage(art,art.width*.58,0,art.height,art.height,x,y,size,size);
    ctx.restore();
  }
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
// Share the same local illustration as the dashboard. Decode once, including under concurrent joins.
let landscape: Promise<Awaited<ReturnType<typeof loadImage>> | null> | undefined;
async function background(ctx: SKRSContext2D, w: number, h: number, accent: string) {
  landscape ??= loadImage(fileURLToPath(new URL("../../../dashboard/public/lilac.png", import.meta.url))).catch(()=>null);
  const art = await landscape;
  ctx.save();
  rounded(ctx,0,0,w,h,24); ctx.clip();
  ctx.fillStyle="#1c1432"; ctx.fillRect(0,0,w,h);
  if (art) {
    const height = w * art.height / art.width;
    ctx.drawImage(art,0,Math.min(0,(h-height)/2),w,height);
  }
  const shade=ctx.createLinearGradient(0,0,w,0);
  shade.addColorStop(0,"#120d25b5"); shade.addColorStop(.48,"#19102d77"); shade.addColorStop(.72,"#22113908");
  ctx.fillStyle=shade;ctx.fillRect(0,0,w,h);
  ctx.restore();
  ctx.strokeStyle=accent+"70";ctx.lineWidth=2;rounded(ctx,1,1,w-2,h-2,23);ctx.stroke();
}

export async function rankCard(o: { name: string; avatarUrl: string; level: number; rank: number; current: number; needed: number; totalXp: number; accent: string }): Promise<AttachmentBuilder> {
  const W = 934, H = 282;
  const c = createCanvas(W, H); const ctx = c.getContext("2d");
  await background(ctx,W,H,o.accent);
  await avatar(ctx,o.avatarUrl,40,40,126,o.accent);
  ctx.fillStyle="#e0cfff";
  ctx.font=`bold 21px ${FONT}`;
  ctx.fillText(`RANK  #${o.rank}     /     LEVEL  ${o.level}`,198,82,385);
  ctx.fillStyle="white";ctx.fillText(fit(ctx,o.name,365,42),196,135,365);
  ctx.fillStyle="#150f2de8";rounded(ctx,28,181,W-56,78,18);ctx.fill();
  const fraction=Math.max(0,Math.min(1,o.current/Math.max(o.needed,1)));
  ctx.fillStyle="#ede6ff";ctx.font=`20px ${FONT}`;
  ctx.fillText(`${o.current.toLocaleString()} / ${o.needed.toLocaleString()} XP`,51,214);
  ctx.textAlign="right";ctx.fillText(`${o.totalXp.toLocaleString()} total XP`,W-51,214);
  ctx.fillStyle="#413852";rounded(ctx,51,229,W-102,10,5);ctx.fill();
  if(fraction>0) {
    const width=(W-102)*fraction;
    const grad=ctx.createLinearGradient(51,0,51+width,0);
    grad.addColorStop(0,o.accent);grad.addColorStop(1,"#f3daff");
    ctx.fillStyle=grad;rounded(ctx,51,229,width,10,Math.min(5,width/2));ctx.fill();
  }
  return new AttachmentBuilder(await c.encode("png"), { name: "rank.png", description: `${o.name} · Rank #${o.rank}, level ${o.level}, ${o.current}/${o.needed} XP, ${o.totalXp} total XP` });
}

export async function welcomeCard(o: { name: string; avatarUrl: string; title: string; memberNumber: number; accent: string }): Promise<AttachmentBuilder> {
  const W=1024,H=342;
  const c=createCanvas(W,H), ctx=c.getContext("2d");
  await background(ctx,W,H,o.accent);
  await avatar(ctx,o.avatarUrl,52,44,102,o.accent);
  ctx.fillStyle="#e5d7ff";ctx.font=`bold 21px ${FONT}`;
  ctx.fillText(`MEMBER   /   ${o.memberNumber.toLocaleString()}`,185,105);
  ctx.fillStyle="white";ctx.fillText(fit(ctx,o.name,525,54),50,228,525);
  ctx.fillStyle="#e1d4ff";ctx.fillText(fit(ctx,o.title,535,29,"normal"),52,285,535);
  return new AttachmentBuilder(await c.encode("png"), { name: "welcome.png" });
}

/** Card colour: the cards' own accent if changed, otherwise the server's brand colour. */
export const cardAccent = (cfg: { cards: { accentColor: string }; general: { accentColor: string } }) =>
  cfg.cards.accentColor.toUpperCase() !== "#DC143C" ? cfg.cards.accentColor :
    /^#[0-9a-f]{6}$/i.test(cfg.general.accentColor) && cfg.general.accentColor.toUpperCase() !== "#DC143C" ? cfg.general.accentColor : "#C9ACFF";

export async function levelUpCard(o: { name: string; avatarUrl: string; level: number; accent: string }): Promise<AttachmentBuilder> {
  const W = 800, H = 200;
  const c = createCanvas(W, H); const ctx = c.getContext("2d");
  await background(ctx,W,H,o.accent);
  await avatar(ctx,o.avatarUrl,36,42,116,o.accent);
  ctx.fillStyle="#e2ccff";ctx.fillText(fit(ctx,o.name,292,26),182,80,292);
  ctx.fillStyle="#ffffff";ctx.fillText(fit(ctx,`Level ${o.level}`,296,51),180,143,296);
  return new AttachmentBuilder(await c.encode("png"), { name: "levelup.png" });
}

export async function leaderboardCard(o: { title: string; rows: { name: string; avatarUrl: string; value: string; sub?: string }[]; accent: string }): Promise<AttachmentBuilder> {
  const rows = o.rows.slice(0, 10);
  const W = 900, rowH = 74, H = 110 + rows.length * rowH + 20;
  const c = createCanvas(W, H); const ctx = c.getContext("2d");
  await background(ctx,W,H,o.accent);
  ctx.fillStyle = "#f4f4f5"; ctx.fillText(fit(ctx, o.title, 490, 34), 40, 66, 490);
  const medals = ["#f5c542", "#c0c6cf", "#cd7f32"];
  for (const [n, r] of rows.entries()) {
    const y = 100 + n * rowH;
    ctx.fillStyle = n % 2 ? "#251c3bf2" : "#171226ed"; rounded(ctx, 28, y, W - 56, rowH - 10, 14); ctx.fill();
    ctx.font = `bold 26px ${FONT}`; ctx.fillStyle = medals[n] ?? "#71717a"; ctx.textAlign = "center"; ctx.fillText(String(n + 1), 66, y + 42); ctx.textAlign = "left";
    await avatar(ctx, r.avatarUrl, 100, y + 8, 48, medals[n] ?? "#3f3f46");
    ctx.fillStyle = "#f4f4f5"; ctx.fillText(fit(ctx, r.name, 420, 24), 166, y + 36);
    if (r.sub) { ctx.font = `16px ${FONT}`; ctx.fillStyle = "#a1a1aa"; ctx.fillText(r.sub, 166, y + 56); }
    ctx.textAlign = "right"; ctx.font = `bold 24px ${FONT}`; ctx.fillStyle = n < 3 ? o.accent : "#e4e4e7"; ctx.fillText(noEmoji(r.value), W - 50, y + 42); ctx.textAlign = "left";
  }
  return new AttachmentBuilder(await c.encode("png"), { name: "leaderboard.png", description: rows.map((r,i)=>`${i+1}. ${r.name} · ${r.value}`).join("\n").slice(0,1000) });
}

export async function serverCard(o: { name: string; iconUrl: string | null; members: number; online: number | null; boosts: number; tier: number; created: Date; channels: number; roles: number; accent: string }): Promise<AttachmentBuilder> {
  const W = 900, H = 300;
  const c = createCanvas(W, H); const ctx = c.getContext("2d");
  await background(ctx,W,H,o.accent);
  const start = o.iconUrl ? 172 : 44;
  if (o.iconUrl) await avatar(ctx,o.iconUrl,40,39,106,o.accent);
  ctx.fillStyle="#ede1ff"; ctx.font=`bold 18px ${FONT}`;
  ctx.fillText(`EST.  ${o.created.toLocaleDateString("en-GB",{month:"long",year:"numeric"}).toUpperCase()}`,start,76);
  ctx.fillStyle="white";ctx.fillText(fit(ctx,o.name,530-start,40),start,126,530-start);
  const stats: [string, string][] = [["Members", o.members.toLocaleString()], ["Online", o.online != null ? o.online.toLocaleString() : "—"], ["Boosts", `${o.boosts} · L${o.tier}`], ["Channels", String(o.channels)], ["Roles", String(o.roles)]];
  stats.forEach(([label, value], n) => {
    const x = 40 + n * 166, y = 180;
    ctx.fillStyle = "#17112dec"; rounded(ctx, x, y, 150, 84, 14); ctx.fill();
    ctx.font = `bold 30px ${FONT}`; ctx.fillStyle = n === 0 ? o.accent : "#f4f4f5"; ctx.fillText(fit(ctx, value, 130, 30), x + 16, y + 44);
    ctx.font = `15px ${FONT}`; ctx.fillStyle = "#a1a1aa"; ctx.fillText(label.toUpperCase(), x + 16, y + 68);
  });
  return new AttachmentBuilder(await c.encode("png"), { name: "server.png", description: `${o.name} · ${stats.map(([label,value])=>`${value} ${label}`).join(", ")}` });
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

/** Compact title artwork for Discord panels, sized for mobile. */
export async function banner(title:string, eyebrow:string, accent:string) {
  const c=createCanvas(960,220), ctx=c.getContext("2d");
  await background(ctx,960,220,accent);
  ctx.fillStyle="#d9c5ff";ctx.fillText(fit(ctx,eyebrow,485,20),50,84,485);
  ctx.fillStyle="#fff";ctx.fillText(fit(ctx,title,496,48),48,147,496);
  return new AttachmentBuilder(await c.encode("png"),{name:"moth.png",description:`${eyebrow} · ${title}`.slice(0,250)});
}

/** Only decorate panels with no custom artwork. Keep Discord's ordinary embed as the fallback. */
export async function panelArt(embed:APIEmbed, canAttach:boolean, title:string, label:string) {
  if (!canAttach || embed.image) return { embeds:[embed] };
  const art = await banner(title,label,"#C9ACFF").catch(()=>null);
  if (!art) return { embeds:[embed] };
  return { embeds:[{...embed,image:{url:"attachment://moth.png"}}],files:[art] };
}
