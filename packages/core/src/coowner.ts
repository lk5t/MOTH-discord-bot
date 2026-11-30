import { parseDuration } from "./util.js";

/**
 * "Talk to MOTH like a co-owner": turns a staff member's plain-English request
 * (with Discord mentions) into one concrete action. Deterministic grammar
 * first; the bot can fall back to an AI provider for anything unusual.
 */

export type CoAction =
  | { kind: "lock" | "unlock"; channelId: string | null; minutes?: number }
  | { kind: "slowmode"; channelId: string | null; seconds: number }
  | { kind: "purge"; channelId: string | null; count: number; userId?: string }
  | { kind: "timeout"; userId: string; minutes: number; reason?: string }
  | { kind: "untimeout"; userId: string }
  | { kind: "kick"; userId: string; reason?: string }
  | { kind: "ban"; userId: string; minutes?: number; reason?: string }
  | { kind: "unban"; userId: string }
  | { kind: "warn"; userId: string; reason: string }
  | { kind: "addrole" | "removerole"; userId: string; roleId: string }
  | { kind: "giveaway"; prize: string; minutes: number; winners: number; channelId: string | null }
  | { kind: "poll"; question: string; options: string[]; channelId: string | null }
  | { kind: "say"; channelId: string; text: string }
  | { kind: "nick"; userId: string; nickname: string | null }
  | { kind: "report"; days: number }
  | { kind: "stats" }
  | { kind: "layout"; request: string }
  | { kind: "help" };

export const RISKY: CoAction["kind"][] = ["lock", "unlock", "slowmode", "purge", "timeout", "untimeout", "kick", "ban", "unban", "warn", "addrole", "removerole", "giveaway", "poll", "say", "nick", "layout"];

export interface Mentions { users: string[]; channels: string[]; roles: string[] }

const minutesOf = (s?: string | null) => { const ms = parseDuration(s ?? ""); return ms ? Math.max(1, Math.round(ms / 60_000)) : undefined; };
const DUR = String.raw`(\d+\s*(?:s|sec|secs|seconds?|m|min|mins|minutes?|h|hr|hrs|hours?|d|days?|w|weeks?))`;
const reasonOf = (t: string) => t.match(/\b(?:for|because|reason:?)\s+(?!\d+\s*(?:s|m|h|d|w|sec|min|hour|day|week))(.{3,200})$/i)?.[1]?.trim();

/** Returns the action, or null if this doesn't look like a command (then it's chat). */
export function parseCoOwner(raw: string, m: Mentions): CoAction | null {
  const t = raw.replace(/<@!?\d+>|<#\d+>|<@&\d+>/g, (x) => x).replace(/\s+/g, " ").trim();
  const text = t.replace(/^(?:hey |yo |ok |okay )?(?:moth[,:]?\s*)?(?:please |pls |can you |could you |would you )?/i, "").trim();
  const lower = text.toLowerCase();
  const user = m.users[0]; const channel = m.channels[0] ?? null; const role = m.roles[0];
  const dur = lower.match(new RegExp(`(?:for|in|ending in|ends in|lasting)\\s+${DUR}`, "i"))?.[1] ?? lower.match(new RegExp(DUR, "i"))?.[1];

  if (/^(help|what can you do|commands)\b/.test(lower)) return { kind: "help" };
  if (/\b(who'?s|who has|who is) (been )?(causing|making) (trouble|problems|drama)|\bmod(eration)? (report|summary)\b|\bwhat happened (today|this week)\b/.test(lower)) return { kind: "report", days: /today|24h|day\b/.test(lower) ? 1 : 7 };
  if (/\b(server stats|how'?s the server|how is the server|stats)\b/.test(lower) && !user) return { kind: "stats" };

  if (/^(un ?lock|open)\b/.test(lower)) return { kind: "unlock", channelId: channel };
  if (/^(lock|close)\b/.test(lower)) return { kind: "lock", channelId: channel, minutes: minutesOf(dur) };
  if (/\bslow ?mode\b/.test(lower)) {
    if (/\b(off|disable|remove|stop)\b/.test(lower)) return { kind: "slowmode", channelId: channel, seconds: 0 };
    const bare = lower.match(/(\d+)\s*$/)?.[1];
    const ms = parseDuration(dur ?? (bare ? `${bare}s` : ""));
    return { kind: "slowmode", channelId: channel, seconds: Math.min(21600, Math.max(1, Math.round((ms ?? 10_000) / 1000))) };
  }
  const purge = lower.match(/^(?:purge|clear|delete|clean|remove)\s+(?:the\s+)?(?:last\s+)?(\d{1,3})\s*(?:messages?|msgs?)?/);
  if (purge) return { kind: "purge", channelId: channel, count: Math.min(100, Number(purge[1])), userId: user };

  if (user) {
    if (/^(un ?timeout|un ?mute|untime ?out)\b/.test(lower)) return { kind: "untimeout", userId: user };
    if (/^(timeout|time out|mute|silence)\b/.test(lower)) return { kind: "timeout", userId: user, minutes: minutesOf(dur) ?? 10, reason: reasonOf(text) };
    if (/^kick\b/.test(lower)) return { kind: "kick", userId: user, reason: reasonOf(text) };
    if (/^(ban|tempban)\b/.test(lower)) return { kind: "ban", userId: user, minutes: minutesOf(dur), reason: reasonOf(text) };
    if (/^warn\b/.test(lower)) return { kind: "warn", userId: user, reason: reasonOf(text) ?? (text.replace(/^warn\s+<@!?\d+>\s*/i, "").trim() || "Warned by staff") };
    if (role && /^(give|add|grant)\b/.test(lower)) return { kind: "addrole", userId: user, roleId: role };
    if (role && /^(remove|take|revoke)\b/.test(lower)) return { kind: "removerole", userId: user, roleId: role };
    const nick = text.match(/^(?:rename|nick(?:name)?)\s+<@!?\d+>\s+(?:to\s+)?(.{1,32})$/i);
    if (nick) return { kind: "nick", userId: user, nickname: /^(reset|clear|none)$/i.test(nick[1].trim()) ? null : nick[1].trim() };
  }
  const unban = lower.match(/^unban\s+(\d{15,22})/);
  if (unban) return { kind: "unban", userId: unban[1] };

  const gw = text.match(/^(?:start |make |create |run |host )?(?:a )?giveaway\s+(?:for\s+)?(.+?)(?:\s+(?:ending|ends|for|in|lasting)\s+.*)?$/i);
  if (gw) {
    const prize = gw[1].replace(new RegExp(`\\s*(?:${DUR}|\\d+\\s*winners?|in <#\\d+>|<#\\d+>)`, "gi"), "").replace(/\s+(ending|ends|for|in|lasting)$/i, "").trim();
    const winners = Number(lower.match(/(\d+)\s*winners?/)?.[1] ?? 1);
    if (prize) return { kind: "giveaway", prize: prize.slice(0, 200), minutes: minutesOf(dur) ?? 1440, winners: Math.min(20, Math.max(1, winners)), channelId: channel };
  }
  const poll = text.match(/^(?:make |create |start )?(?:a )?poll:?\s+(.+?\?)\s*(?:options?:?\s*)?(.*)$/i);
  if (poll) {
    const options = poll[2].split(/\s*(?:,|\bor\b|\|)\s*/i).map((o) => o.replace(/<#\d+>/g, "").trim()).filter(Boolean).slice(0, 10);
    return { kind: "poll", question: poll[1].replace(/<#\d+>/g, "").trim(), options: options.length >= 2 ? options : ["Yes", "No"], channelId: channel };
  }
  const say = text.match(/^(?:say|announce|post|send)\s+(?:in\s+)?<#(\d+)>:?\s+(.{1,1800})$/i) ?? text.match(/^(?:say|announce|post|send)\s+(.{1,1800}?)\s+in\s+<#(\d+)>$/i);
  if (say) return /^\d+$/.test(say[1]) ? { kind: "say", channelId: say[1], text: say[2] } : { kind: "say", channelId: say[2], text: say[1] };

  if (/\b(create|make|add|set ?up|build|delete|remove|rename|reorganise|reorganize|organise|organize|move)\b.*\b(channel|category|categories|role|section|server|layout)\b/i.test(lower)) return { kind: "layout", request: text };
  return null;
}

/** Short human description used in the confirmation prompt. */
export function describeCoAction(a: CoAction): string {
  const u = (id: string) => `<@${id}>`; const c = (id: string | null) => (id ? `<#${id}>` : "this channel");
  switch (a.kind) {
    case "lock": return `🔒 Lock ${c(a.channelId)}${a.minutes ? ` for ${a.minutes} min` : ""}`;
    case "unlock": return `🔓 Unlock ${c(a.channelId)}`;
    case "slowmode": return a.seconds ? `🐢 Slowmode ${a.seconds}s in ${c(a.channelId)}` : `🐢 Turn off slowmode in ${c(a.channelId)}`;
    case "purge": return `🧹 Delete the last ${a.count} messages${a.userId ? ` from ${u(a.userId)}` : ""} in ${c(a.channelId)}`;
    case "timeout": return `⏱️ Time out ${u(a.userId)} for ${a.minutes} min${a.reason ? ` — ${a.reason}` : ""}`;
    case "untimeout": return `⏱️ Remove ${u(a.userId)}'s timeout`;
    case "kick": return `👢 Kick ${u(a.userId)}${a.reason ? ` — ${a.reason}` : ""}`;
    case "ban": return `🔨 Ban ${u(a.userId)}${a.minutes ? ` for ${Math.round(a.minutes / 1440) >= 1 ? `${Math.round(a.minutes / 1440)} day(s)` : `${a.minutes} min`}` : ""}${a.reason ? ` — ${a.reason}` : ""}`;
    case "unban": return `♻️ Unban \`${a.userId}\``;
    case "warn": return `⚠️ Warn ${u(a.userId)} — ${a.reason}`;
    case "addrole": return `➕ Give <@&${a.roleId}> to ${u(a.userId)}`;
    case "removerole": return `➖ Remove <@&${a.roleId}> from ${u(a.userId)}`;
    case "giveaway": return `🎉 Giveaway for **${a.prize}** — ${a.winners} winner(s), ends in ${a.minutes >= 1440 ? `${Math.round(a.minutes / 1440)} day(s)` : `${a.minutes} min`} in ${c(a.channelId)}`;
    case "poll": return `📊 Poll “${a.question}” (${a.options.join(" / ")}) in ${c(a.channelId)}`;
    case "say": return `📣 Post in <#${a.channelId}>: “${a.text.slice(0, 200)}”`;
    case "nick": return a.nickname ? `🏷️ Rename ${u(a.userId)} to “${a.nickname}”` : `🏷️ Reset ${u(a.userId)}'s nickname`;
    case "layout": return `🏗️ Draft a layout change: “${a.request.slice(0, 200)}”`;
    case "report": return `📋 Moderation report for the last ${a.days === 1 ? "24 hours" : "7 days"}`;
    case "stats": return "📈 Server stats";
    case "help": return "Help";
  }
}
