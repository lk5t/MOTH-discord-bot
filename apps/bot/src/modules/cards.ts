import { hex, seedFor, serverAccent, type Identity } from "../lib/identity.js";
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
    ctx.fillStyle=ring;ctx.font=`bold ${size*.52}px ${FONT}`;ctx.textAlign="center";ctx.fillText("?",x+size/2,y+size*.68);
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
// Only Discord-generated guild assets are accepted. Bound decoded memory and reuse concurrent loads.
const assets = new Map<string,Promise<Awaited<ReturnType<typeof loadImage>> | null>>();
function guildArt(url?:string|null) {
  if (!url || !/^https:\/\/cdn\.discordapp\.com\/(banners|icons)\//.test(url)) return null;
  const cached=assets.get(url);
  if (cached) return cached;
  if (assets.size>=12) assets.delete(assets.keys().next().value!);
  const img=fetch(url,{redirect:"error",signal:AbortSignal.timeout(2400)})
    .then(async res=>res.ok ? loadImage(Buffer.from(await res.arrayBuffer())) : null)
    .catch(()=>null).then(result=>{if(!result) assets.delete(url);return result;});
  assets.set(url,img);
  return img;
}

let moth: ReturnType<typeof loadImage> | undefined;
function mothSec(server?:Identity) {
  return server?.name.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]/g,"").includes("mothsec");
}

async function background(ctx:SKRSContext2D,w:number,h:number,accent:string,server?:Identity,mark=true) {
  if (mothSec(server)) {
    moth ??= loadImage(new URL("../../assets/death-moth.png",import.meta.url));
    const emblem=await moth;
    const wide=w/h>4;
    const width=wide ? 416 : w*.31;
    const height=width*emblem.height/emblem.width;
    ctx.save();
    ctx.fillStyle="#000";ctx.fillRect(0,0,w,h);
    const fade=ctx.createLinearGradient(0,0,w*.62,0);
    fade.addColorStop(0,"#181214");fade.addColorStop(1,"#000");
    ctx.fillStyle=fade;ctx.fillRect(0,0,w,h);
    ctx.fillStyle="#cc181d";ctx.fillRect(0,0,7,h);
    if(mark) ctx.drawImage(emblem,w-width-14,wide?(h-height)/2:12,width,height);
    ctx.restore();
    return;
  }
  const [art,icon]=await Promise.all([guildArt(server?.banner),guildArt(mark ? server?.icon : null)]);
  const seed=seedFor(server?.id ?? accent);
  ctx.save();
  rounded(ctx,0,0,w,h,18);ctx.clip();
  ctx.fillStyle="#101419";ctx.fillRect(0,0,w,h);
  const top=Math.min(h,w*.35);
  if (art) {
    const scale=Math.max(w/art.width,top/art.height);
    ctx.drawImage(art,(w-art.width*scale)/2,(top-art.height*scale)/2,art.width*scale,art.height*scale);
  } else {
    const wash=ctx.createLinearGradient(w*.35,0,w,top);
    wash.addColorStop(0,"#14191f");wash.addColorStop(1,accent+"9c");
    ctx.fillStyle=wash;ctx.fillRect(0,0,w,top);
    ctx.strokeStyle=accent+"77";ctx.lineWidth=2;
    const name=server?.name ?? "";
    const variant=/racing|rally|esports|motors|speed/i.test(name) ? 1 :
      /labs|tech|code|engineering|studio/i.test(name) ? 0 :
      /music|radio|records|outdoor|hiking|nature|forest/i.test(name) ? 2 : seed%3;
    for(let i=0;i<32;i++){
      ctx.beginPath();
      if(variant===0) {
        ctx.arc(w*.84,top*.48,36+i*13,0,Math.PI*2);
      } else if(variant===1) {
        ctx.moveTo(w*.40+i*24,top);ctx.lineTo(w*.40+i*24+top*.66,0);
        ctx.lineWidth=i%5===0?10:2;
      } else {
        for(let x=0;x<=w;x+=6) ctx.lineTo(x,top*(i/24+.14*Math.sin(x/99+i*.12)+.07*Math.sin(x/45+seed)));
      }
      ctx.stroke();
    }
  }
  const shade=ctx.createLinearGradient(0,0,w,0);
  shade.addColorStop(0,"#0c1016fc");shade.addColorStop(.49,"#0c1016df");shade.addColorStop(.85,"#0c101638");
  ctx.fillStyle=shade;ctx.fillRect(0,0,w,h);
  if(mark && server) {
    const side=Math.min(w*.14,top*.54), x=w*.83-side/2,y=top*(w/h < 3.5 ? .34 : .49)-side/2;
    ctx.save();
    rounded(ctx,x,y,side,side,side*.22);ctx.clip();
    ctx.fillStyle="#0f141df0";ctx.fillRect(x,y,side,side);
    if(icon) ctx.drawImage(icon,x,y,side,side);
    else {
      const initials=server.name.match(/[\p{L}\p{N}]+/gu)?.slice(0,2).map(s=>Array.from(s)[0]).join("").toUpperCase() || "•";
      ctx.fillStyle="#fff";ctx.font=`bold ${side*.46}px ${FONT}`;ctx.textAlign="center";ctx.textBaseline="middle";
      ctx.fillText(initials,x+side/2,y+side*.52,side*.86);
    }
    ctx.restore();
  }
  ctx.fillStyle=accent;ctx.fillRect(0,0,7,h);
  ctx.restore();
}

export async function rankCard(o: { name: string; avatarUrl: string; level: number; rank: number; current: number; needed: number; totalXp: number; accent: string; server?: Identity }): Promise<AttachmentBuilder> {
  const W = 934, H = 282;
  const c = createCanvas(W, H); const ctx = c.getContext("2d");
  await background(ctx,W,H,o.accent,o.server);
  await avatar(ctx,o.avatarUrl,40,40,126,o.accent);
  ctx.fillStyle="#c6d0db";
  ctx.font=`bold 21px ${FONT}`;
  ctx.fillText(`RANK  #${o.rank}     /     LEVEL  ${o.level}`,198,82,385);
  ctx.fillStyle="white";ctx.fillText(fit(ctx,o.name,365,42),196,135,365);
  ctx.fillStyle="#090e14eb";rounded(ctx,28,181,W-56,78,18);ctx.fill();
  const fraction=Math.max(0,Math.min(1,o.current/Math.max(o.needed,1)));
  ctx.fillStyle="#c6d0db";ctx.font=`20px ${FONT}`;
  ctx.fillText(`${o.current.toLocaleString()} / ${o.needed.toLocaleString()} XP`,51,214);
  ctx.textAlign="right";ctx.fillText(`${o.totalXp.toLocaleString()} total XP`,W-51,214);
  ctx.fillStyle="#394149";rounded(ctx,51,229,W-102,10,5);ctx.fill();
  if(fraction>0) {
    const width=(W-102)*fraction;
    const grad=ctx.createLinearGradient(51,0,51+width,0);
    grad.addColorStop(0,o.accent);grad.addColorStop(1,"#f2faff");
    ctx.fillStyle=grad;rounded(ctx,51,229,width,10,Math.min(5,width/2));ctx.fill();
  }
  return new AttachmentBuilder(await c.encode("png"), { name: "rank.png", description: `${o.name} · Rank #${o.rank}, level ${o.level}, ${o.current}/${o.needed} XP, ${o.totalXp} total XP` });
}

export async function welcomeCard(o: { name: string; avatarUrl: string; title: string; memberNumber: number; accent: string; server?: Identity }): Promise<AttachmentBuilder> {
  const W=1024,H=342;
  const c=createCanvas(W,H), ctx=c.getContext("2d");
  await background(ctx,W,H,o.accent,o.server);
  await avatar(ctx,o.avatarUrl,52,44,102,o.accent);
  ctx.fillStyle="#c6d0db";ctx.font=`bold 21px ${FONT}`;
  ctx.fillText(`MEMBER   /   ${o.memberNumber.toLocaleString()}`,185,105);
  ctx.fillStyle="white";ctx.fillText(fit(ctx,o.name,525,54),50,228,525);
  ctx.fillStyle="#c6d0db";ctx.fillText(fit(ctx,o.title,535,29,"normal"),52,285,535);
  return new AttachmentBuilder(await c.encode("png"), { name: "welcome.png" });
}

/** Card colour: the cards' own accent if changed, otherwise the server's brand colour. */
export const cardAccent = (cfg: { cards:{accentColor:string}; general:{accentColor:string;automaticAccent?:boolean} }, guildId:string) =>
  cfg.cards.accentColor.toUpperCase() !== "#DC143C" ? cfg.cards.accentColor : hex(serverAccent(guildId,cfg.general));

export async function levelUpCard(o: { name: string; avatarUrl: string; level: number; accent: string; server?: Identity }): Promise<AttachmentBuilder> {
  const W = 800, H = 200;
  const c = createCanvas(W, H); const ctx = c.getContext("2d");
  await background(ctx,W,H,o.accent,o.server);
  await avatar(ctx,o.avatarUrl,36,42,116,o.accent);
  ctx.fillStyle="#c6d0db";ctx.fillText(fit(ctx,o.name,292,26),182,80,292);
  ctx.fillStyle="#ffffff";ctx.fillText(fit(ctx,`Level ${o.level}`,296,51),180,143,296);
  return new AttachmentBuilder(await c.encode("png"), { name: "levelup.png" });
}

export async function leaderboardCard(o: { title: string; rows: { name: string; avatarUrl: string; value: string; sub?: string }[]; accent: string; server?: Identity }): Promise<AttachmentBuilder> {
  const rows = o.rows.slice(0, 10);
  const W = 900, rowH = 74, H = 110 + rows.length * rowH + 20;
  const c = createCanvas(W, H); const ctx = c.getContext("2d");
  await background(ctx,W,H,o.accent,o.server,false);
  ctx.fillStyle = "#f4f4f5"; ctx.fillText(fit(ctx, o.title, 490, 34), 40, 66, 490);
  const medals = ["#f5c542", "#c0c6cf", "#cd7f32"];
  for (const [n, r] of rows.entries()) {
    const y = 100 + n * rowH;
    ctx.fillStyle = n % 2 ? "#1d252ef2" : "#10161eef"; rounded(ctx, 28, y, W - 56, rowH - 10, 14); ctx.fill();
    ctx.font = `bold 26px ${FONT}`; ctx.fillStyle = medals[n] ?? "#71717a"; ctx.textAlign = "center"; ctx.fillText(String(n + 1), 66, y + 42); ctx.textAlign = "left";
    await avatar(ctx, r.avatarUrl, 100, y + 8, 48, medals[n] ?? "#3f3f46");
    ctx.fillStyle = "#f4f4f5"; ctx.fillText(fit(ctx, r.name, 420, 24), 166, y + 36);
    if (r.sub) { ctx.font = `16px ${FONT}`; ctx.fillStyle = "#a1a1aa"; ctx.fillText(r.sub, 166, y + 56); }
    ctx.textAlign = "right"; ctx.font = `bold 24px ${FONT}`; ctx.fillStyle = n < 3 ? o.accent : "#e4e4e7"; ctx.fillText(noEmoji(r.value), W - 50, y + 42); ctx.textAlign = "left";
  }
  return new AttachmentBuilder(await c.encode("png"), { name: "leaderboard.png", description: rows.map((r,i)=>`${i+1}. ${r.name} · ${r.value}`).join("\n").slice(0,1000) });
}

export async function serverCard(o: { name: string; iconUrl: string | null; members: number; online: number | null; boosts: number; tier: number; created: Date; channels: number; roles: number; accent: string; server?: Identity }): Promise<AttachmentBuilder> {
  const W = 900, H = 300;
  const c = createCanvas(W, H); const ctx = c.getContext("2d");
  await background(ctx,W,H,o.accent,o.server,!o.iconUrl);
  const start = o.iconUrl ? 172 : 44;
  if (o.iconUrl) await avatar(ctx,o.iconUrl,40,39,106,o.accent);
  ctx.fillStyle="#c6d0db"; ctx.font=`bold 18px ${FONT}`;
  ctx.fillText(`EST.  ${o.created.toLocaleDateString("en-GB",{month:"long",year:"numeric"}).toUpperCase()}`,start,76);
  ctx.fillStyle="white";ctx.fillText(fit(ctx,o.name,530-start,40),start,126,530-start);
  const stats: [string, string][] = [["Members", o.members.toLocaleString()], ["Online", o.online != null ? o.online.toLocaleString() : "—"], ["Boosts", `${o.boosts} · L${o.tier}`], ["Channels", String(o.channels)], ["Roles", String(o.roles)]];
  stats.forEach(([label, value], n) => {
    const x = 40 + n * 166, y = 180;
    ctx.fillStyle = "#0b1018ed"; rounded(ctx, x, y, 150, 84, 14); ctx.fill();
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
export async function banner(title:string, eyebrow:string, accent:string, server?:Identity) {
  const c=createCanvas(960,220), ctx=c.getContext("2d");
  await background(ctx,960,220,accent,server);
  if (server) eyebrow = `${server.name.toUpperCase()}   /   ${eyebrow}`;
  ctx.fillStyle=mothSec(server)?"#ff5349":"#c6d0db";ctx.fillText(fit(ctx,eyebrow,485,20),50,84,485);
  ctx.fillStyle="#fff";ctx.fillText(fit(ctx,mothSec(server)?title.toUpperCase():title,496,48),48,147,496);
  return new AttachmentBuilder(await c.encode("png"),{name:"moth.png",description:`${eyebrow} · ${title}`.slice(0,250)});
}

/** Only decorate panels with no custom artwork. Keep Discord's ordinary embed as the fallback. */
export async function panelArt(embed:APIEmbed, canAttach:boolean, title:string, label:string, server?:Identity, accent?:number) {
  const color=accent ?? serverAccent(server?.id ?? title);
  if (accent!==undefined && (embed.color==null || [0xdc143c,0xc9acff].includes(embed.color))) embed={...embed,color};
  if (!canAttach || embed.image) return { embeds:[embed] };
  const art = await banner(title,label,hex(color),server).catch(()=>null);
  if (!art) return { embeds:[embed] };
  return { embeds:[{...embed,color:embed.color == null || [0xdc143c,0xc9acff].includes(embed.color) ? color : embed.color,image:{url:"attachment://moth.png"}}],files:[art] };
}
