import type { Guild } from "discord.js";
import type { GuildConfig } from "@moth/core";

export interface Identity {
  id: string;
  name: string;
  icon: string | null;
  banner: string | null;
}

export function identity(guild: Guild): Identity {
  return {
    id: guild.id, name: guild.name,
    icon: guild.iconURL({ extension:"png", size:256, forceStatic:true }),
    banner: guild.bannerURL({ extension:"png", size:1024, forceStatic:true }),
  };
}

export function seedFor(id:string) {
  let hash=2166136261;
  for (const c of id) hash = Math.imul(hash ^ c.charCodeAt(0),16777619);
  return hash >>> 0;
}

const palette = [0x38bdf8,0xe39c40,0x5ed5ad,0x7289ff,0xff755a,0x94b9ce,0xd4ef64,0x21bfcd];
export function serverAccent(id:string, general?: Pick<GuildConfig["general"],"accentColor"|"automaticAccent">) {
  const value=general?.accentColor?.replace(/^#/,"");
  if (value && /^[\da-f]{6}$/i.test(value) && !(general?.automaticAccent ?? /^(dc143c|c9acff)$/i.test(value))) {
    return parseInt(value,16);
  }
  return palette[seedFor(id)%palette.length];
}

export const hex = (color:number) => "#" + color.toString(16).padStart(6,"0");
