import { blueprintSchema, type Blueprint, type BlueprintInput } from "./blueprint.js";
import { archetype, ARCHETYPES, detectArchetype, type ArchChannel, type Archetype, type ArchTicket } from "./archetypes.js";
import { normaliseName } from "../util.js";

/**
 * Architect v2. Design = archetype (hand-made layout for the kind of server)
 * + the user's explicit requirements (always honoured) − exclusions.
 * Every requirement is checked against the result and reported back.
 */

export interface Requirements {
  name?: string;
  archetype?: string;
  topics: string[];
  channels: { name: string; type: "text" | "voice" | "forum" | "announcement"; section?: string }[];
  sections: { name: string; channels: string[] }[];
  roles: string[];
  tickets: string[];
  exclude: string[];
  emoji?: boolean;
  private: string[];
  /** Short DM for new members, written for this server (by the AI when available). */
  welcomeDm?: string;
  /** Server icon: "generate", an https URL or a data:image URI (from the interview). */
  icon?: string;
}

const ONE = String.raw`[a-z0-9][\w'&+-]*`;
const PHRASE = String.raw`(${ONE}(?:\s+${ONE}){0,3})`;
const LEAD = /^(a|an|the|some|my|our|new|own|separate|private|public|dedicated|few|couple|lot|lots|bunch|nice|good|cool|proper|main|basic|with|and|also|plus|including|for|of|to|then|or)\s+/i;
const TRAIL = /\s+(and|with|for|of|to|or|the|a|an|also|plus|please|too)$/i;
/** Strips filler words from both ends: "with a gaming" → "gaming", "stream-schedule and" → "stream-schedule". */
const clean = (raw: string) => {
  let s = raw.replace(/["“”'`#@]/g, "").trim();
  for (let i = 0; i < 4; i++) s = s.replace(LEAD, "").replace(TRAIL, "").trim();
  return s;
};
/** Phrase containing a connector word is two things glued together — not one name. */
const glued = (s: string) => /\b(with|and|called|named|for)\b/i.test(s);
const listOf = (s: string) => s.split(/\s*(?:,|\band\b|&|\+|\/|;)\s*/i).map(clean).filter((x) => x && x.length <= 40 && !/^(etc|more|stuff|things?|so on)$/i.test(x));

/** Words for things people turn off. */
const EXCLUDE_MAP: Record<string, string[]> = {
  voice: ["voice", "vc", "voice channels", "voice chat"], memes: ["memes", "meme"], leveling: ["levels", "leveling", "levelling", "xp", "ranks"],
  economy: ["economy", "coins", "currency"], verification: ["verification", "verify", "captcha"], tickets: ["tickets", "ticket", "support tickets"],
  giveaways: ["giveaways", "giveaway"], emoji: ["emoji", "emojis", "emotes in names", "icons"], suggestions: ["suggestions", "feedback"],
  media: ["media", "clips", "images"], nsfw: ["nsfw"], staff: ["staff section", "staff channels"], faq: ["faq"], roles: ["self roles", "reaction roles", "role menus"],
  applications: ["applications", "staff applications"], events: ["events"],
};

export function extractRequirements(prompt: string): Requirements {
  const t = ` ${prompt.replace(/\s+/g, " ")} `;
  const lower = t.toLowerCase();
  const r: Requirements = { topics: [], channels: [], sections: [], roles: [], tickets: [], exclude: [], private: [] };

  // Server name: "server called X", "named X", "for X" at the start.
  r.name = t.match(/\b(?:server|community|discord|hub|guild|it)\s+(?:called|named)\s+["“']?([^"”'.,!\n]{2,40}?)["”']?(?=[.,!\n]|\s+(?:with|for|that|and|where|which)\b|$)/i)?.[1]?.trim();

  // Exclusions: "no X", "without X", "don't want X", "skip X".
  for (const m of t.matchAll(/\b(?:no|without|don'?t (?:want|need|add|include)|do not (?:want|need|add|include)|skip|exclude|not? any)\s+(?:any\s+)?([\w\s-]{2,30}?)(?=[,.;!]|\s+(?:and|or|but|please|channels?)\b|$)/gi)) {
    const phrase = m[1].toLowerCase().trim();
    for (const [key, words] of Object.entries(EXCLUDE_MAP)) if (words.some((w) => phrase === w || phrase.startsWith(`${w} `) || phrase.endsWith(` ${w}`))) r.exclude.push(key);
  }
  if (/\b(no|without)\s+emojis?\b|\bplain (names|text)\b|\bminimal(ist)?\b/i.test(t)) r.emoji = false;
  else if (/\b(with|use|add)\s+emojis?\b|\bemoji (names|style)\b/i.test(t)) r.emoji = true;

  // Sections: "a X section/category", "sections for X, Y and Z".
  const addSection = (n: string) => { const c = clean(n); if (c && !glued(c) && !r.sections.some((x) => normaliseName(x.name) === normaliseName(c))) r.sections.push({ name: c, channels: [] }); };
  for (const m of t.matchAll(new RegExp(String.raw`\b(?:a|an)\s+${PHRASE}\s+(?:section|category|area|zone)\b`, "gi"))) addSection(m[1]);
  for (const m of t.matchAll(/\b(?:sections|categories)\s+(?:for|called|named|like)\s+([^.!\n]+?)(?=[.!\n]|\s+(?:with|where)\b|$)/gi)) for (const s of listOf(m[1])) addSection(s);
  // "a X section with A, B and C" → channels for that section.
  for (const m of t.matchAll(new RegExp(String.raw`\b${PHRASE}\s+(?:section|category)\s+(?:with|containing|that has|including)\s+([^.!\n]+?)(?=[.!\n]|$)`, "gi"))) {
    const sec = clean(m[1]);
    if (!sec || glued(sec)) continue;
    const chans = listOf(m[2].replace(/\b(channels?|rooms?)\b/gi, ""));
    const existing = r.sections.find((s) => normaliseName(s.name) === normaliseName(sec));
    if (existing) existing.channels.push(...chans); else r.sections.push({ name: sec, channels: chans });
    for (const c of chans) r.channels.push({ name: c, type: /\b(vc|voice|call|lounge|room)\b/i.test(c) ? "voice" : "text", section: sec });
  }

  // Channels: "#name", "a channel called X", "an X channel", "channels for X, Y", "X voice channel".
  const addCh = (name: string, type: Requirements["channels"][number]["type"] = "text") => {
    const n = clean(name);
    if (!n || n.length < 2 || glued(n) || /^(text|voice|forum|announcement|new|the|support|ticket)s?$/i.test(n)) return;
    if (!r.channels.some((c) => normaliseName(c.name) === normaliseName(n))) r.channels.push({ name: n, type });
  };
  for (const m of t.matchAll(/#([a-z0-9][\w-]{1,40})/gi)) addCh(m[1]);
  for (const m of t.matchAll(/\b(voice |forum |announcement |text )?channels?\s+(?:called|named)\s+["“']?([^"”'.,!\n]{2,40}?)["”']?(?=[.,!\n]|\s+(?:and|with|for|where)\b|$)/gi)) addCh(m[2], (m[1]?.trim() as "voice") || "text");
  for (const m of t.matchAll(new RegExp(String.raw`\b(?:a|an)\s+${PHRASE}\s+(voice |forum |announcements? |text )?(?:channel|chat|vc)\b`, "gi"))) {
    const kind = m[2]?.trim().replace(/s$/, "") as Requirements["channels"][number]["type"] | undefined;
    addCh(m[1], kind ?? (/\bvc\b/i.test(m[0]) ? "voice" : "text"));
  }
  for (const m of t.matchAll(/\b(voice )?channels?\s+(?:for|like)\s+([^.!\n]+?)(?=[.!\n]|\s+(?:with|where|so)\b|$)/gi)) for (const c of listOf(m[2])) addCh(c, m[1] ? "voice" : "text");

  // Roles: "a role called X", "roles for X, Y", "an X role", "@X".
  const addRole = (name: string) => { const n = clean(name).replace(/\s+role$/i, ""); if (n && n.length >= 2 && n.length <= 32 && !r.roles.some((x) => normaliseName(x) === normaliseName(n))) r.roles.push(n.replace(/\b\w/g, (c) => c.toUpperCase())); };
  for (const m of t.matchAll(/\broles?\s+(?:called|named)\s+["“']?([^"”'.,!\n]{2,32}?)["”']?(?=[.,!\n]|\s+(?:and|with|for)\b|$)/gi)) addRole(m[1]);
  for (const m of t.matchAll(/\broles\s+(?:for|like)\s+([^.!\n]+?)(?=[.!\n]|\s+(?:with|where)\b|$)/gi)) for (const x of listOf(m[1])) addRole(x);
  for (const m of t.matchAll(new RegExp(String.raw`\b(?:a|an)\s+${PHRASE}\s+role\b`, "gi"))) addRole(m[1]);
  for (const m of t.matchAll(/(?:^|\s)@([a-z][\w-]{1,30})/gi)) if (!/^(everyone|here)$/i.test(m[1])) addRole(m[1]);

  // Ticket types: "tickets for X, Y and Z", "X tickets", "support for X".
  const addTicket = (name: string) => { if (glued(name)) return; const n = clean(name).replace(/\b(tickets?|support|requests?)$/i, "").trim(); if (n && n.length >= 3 && !r.tickets.some((x) => normaliseName(x) === normaliseName(n))) r.tickets.push(n); };
  for (const m of t.matchAll(/\btickets?\s+(?:for|about|covering|types?:?|categories?:?|like)\s+([^.!\n]+?)(?=[.!\n]|\s+(?:with|where|so)\b|$)/gi)) for (const x of listOf(m[1])) addTicket(x);
  for (const m of t.matchAll(/\b((?:[a-z0-9][\w'&+-]*\s+)?[a-z0-9][\w'&+-]*)\s+tickets?\b/gi)) { if (/\b(and|with|for|or|the|of)$/i.test(m[1].trim())) continue; const p2 = clean(m[1]); if (p2 && !glued(p2) && !/^(support|private|some|open|new|ticket)$/i.test(p2)) addTicket(p2); }
  for (const m of t.matchAll(/\bsupport\s+for\s+([^.!\n]+?)(?=[.!\n]|$)/gi)) for (const x of listOf(m[1])) addTicket(x);

  // Private things: "private X", "staff-only X".
  for (const m of t.matchAll(new RegExp(String.raw`\b(?:private|staff[- ]only|hidden)\s+${PHRASE}`, "gi"))) r.private.push(clean(m[1]));

  r.archetype = detectArchetype(lower).key;
  return r;
}

const TICKET_HINTS: [RegExp, Omit<ArchTicket, "label">][] = [
  [/purchas|buy|order|shop|store/i, { emoji: "🛒", description: "Buying or order questions", questions: [{ label: "What would you like / what did you order?" }, { label: "Order or transaction ID (if any)", required: false }] }],
  [/refund|chargeback|money back/i, { emoji: "↩️", description: "Refunds and replacements", staff: ["admin"], questions: [{ label: "Order ID" }, { label: "Reason", long: true }] }],
  [/pay|billing|invoice/i, { emoji: "💳", description: "Payments and invoices", staff: ["admin"], questions: [{ label: "Transaction / invoice ID" }, { label: "What's the problem?", long: true }] }],
  [/report|scam|cheat|hack/i, { emoji: "🚩", description: "Report someone privately", staff: ["moderator"], priority: "high", questions: [{ label: "Who are you reporting?" }, { label: "What happened?", long: true }, { label: "Proof (links)", long: true, required: false }] }],
  [/appeal|unban|ban/i, { emoji: "⚖️", description: "Appeal a punishment", staff: ["admin"], questions: [{ label: "What punishment?" }, { label: "Why should it be lifted?", long: true }] }],
  [/bug|glitch|broken|error/i, { emoji: "🐛", description: "Report a bug", questions: [{ label: "What's broken?", long: true }, { label: "How to reproduce it", long: true, required: false }] }],
  [/partner|collab|sponsor|business/i, { emoji: "🤝", description: "Partnerships and business", staff: ["admin"], questions: [{ label: "Who are you?" }, { label: "Your proposal", long: true }] }],
  [/staff|apply|application|recruit|hiring|join the team/i, { emoji: "📝", description: "Apply to join the team", staff: ["admin"], questions: [{ label: "Age and timezone" }, { label: "Experience", long: true }, { label: "Why you?", long: true }] }],
  [/whitelist/i, { emoji: "🪪", description: "Apply for whitelist", questions: [{ label: "Age and timezone" }, { label: "Experience", long: true }] }],
  [/account|login|password|2fa/i, { emoji: "🔐", description: "Account problems", priority: "high", questions: [{ label: "Account name / email" }, { label: "What's wrong?", long: true }] }],
  [/question|general|help|other/i, { emoji: "💬", description: "Anything else", questions: [{ label: "How can we help?", long: true }] }],
];
function ticketFromLabel(label: string): ArchTicket {
  const hint = TICKET_HINTS.find(([re]) => re.test(label))?.[1] ?? { emoji: "🎫", description: label, questions: [{ label: "Tell us what you need", long: true }] };
  return { label: label.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 80), ...hint };
}

const SECTION_HINTS: [RegExp, string[]][] = [
  [/vc|voice|call|lounge|room|party|squad/i, ["voice"]],
  [/clip|media|art|meme|screenshot|photo|showcase|build|fan/i, ["community", "content", "gallery", "city", "fans"]],
  [/announce|news|update|changelog|release|patch|status|event/i, ["news", "product", "content", "store", "project"]],
  [/staff|mod|admin|log|team/i, ["staff"]],
  [/buy|shop|store|product|price|deal|restock|vouch|review/i, ["store", "trust"]],
  [/help|question|faq|support/i, ["help", "community"]],
];

export interface RequirementCheck { label: string; ok: boolean }
export interface DesignResult { blueprint: Blueprint; archetype: Archetype; requirements: Requirements; checks: RequirementCheck[]; reply: string }

/** Builds the full server: archetype + requirements − exclusions. Deterministic. */
export function designServer(req: Requirements, opts: { serverName?: string; existingNames?: string[] } = {}): DesignResult {
  const a = archetype(req.archetype ?? "") ?? detectArchetype(opts.existingNames?.join(" ") ?? "");
  const ex = new Set(req.exclude);
  const emoji = req.emoji ?? (a.tone !== "professional" || !ex.has("emoji"));
  const useEmoji = emoji && !ex.has("emoji");
  const DEFAULT_NAMES: Record<string, string> = { shop: "The Shop", minecraft: "Minecraft Network", fivem: "City RP", saas: "Product Community", esports: "Esports HQ", creator: "Creator Community", gaming: "Gaming Hub", roleplay: "The Realm", education: "Study Hall", developer: "Dev Hub", art: "Art Studio", agency: "Agency", crypto: "Project Hub", music: "Music Hub", community: "The Hangout" };
  const name = req.name ?? opts.serverName ?? DEFAULT_NAMES[a.key] ?? "My Server";
  const ch = (c: Pick<ArchChannel, "name" | "emoji" | "type">) => (c.type === "voice" ? `${useEmoji ? `${c.emoji === "🔊" ? "🔊" : c.emoji} ` : ""}${c.name}` : useEmoji ? `${c.emoji}┃${c.name}` : c.name);
  const catName = (emojiIcon: string, n: string) => (useEmoji ? `${emojiIcon} ${n.toUpperCase()}` : n);

  // ── roles ──
  const roles: NonNullable<BlueprintInput["roles"]> = [
    { key: "owner", name: "Owner", color: a.color, hoist: true, preset: "admin" },
    { key: "admin", name: "Admin", color: "#B91C1C", hoist: true, preset: "manager" },
    ...a.staff.map((r) => ({ key: r.key, name: r.name, color: r.color, hoist: r.hoist, preset: r.preset })),
  ];
  const staffKeys = a.staff.filter((r) => ["moderator", "support", "manager"].includes(r.preset)).map((r) => r.key);
  const modKey = a.staff.find((r) => r.preset === "moderator")?.key ?? "admin";
  for (const r of a.extraRoles) roles.push({ key: r.key, name: r.name, color: r.color, hoist: r.hoist, preset: r.preset });
  const sing = (x: string) => normaliseName(x).replace(/[^a-z0-9]/g, "").replace(/s$/, "");
  for (const want of req.roles) if (!roles.some((r) => sing(r.name) === sing(want) || sing(r.name).startsWith(sing(want)))) roles.push({ key: `req_${normaliseName(want).replace(/[^a-z0-9]+/g, "_")}`, name: want, preset: /staff|mod|admin|helper|support/i.test(want) ? "moderator" : "member", hoist: true });
  const pings = ex.has("roles") ? [] : a.pings;
  for (const p of pings) roles.push({ key: p.key, name: `${p.label} Ping`, preset: "cosmetic", mentionable: true });
  roles.push({ key: "member", name: a.memberRole, color: "#71717A", preset: "member" });

  // ── categories ──
  // Verification is always part of a MOTH server: nobody sees anything until they verify.
  const verification = !ex.has("verification");
  const start: NonNullable<BlueprintInput["channels"]> = [];
  if (verification) start.push({ key: "verify", name: ch({ name: "verify", emoji: "✅" }), readOnly: true, topic: "Press Verify to unlock the server." });
  start.push({ key: "welcome", name: ch({ name: "welcome", emoji: "👋" }), readOnly: true }, { key: "rules", name: ch({ name: "rules", emoji: "📜" }), readOnly: true });
  start.push({ key: "announcements", name: ch({ name: "announcements", emoji: "📢" }), type: "announcement", readOnly: true });
  for (const c of a.info) start.push({ key: c.key, name: ch(c), type: c.type, readOnly: c.readOnly, topic: c.topic });
  if (!ex.has("faq")) start.push({ key: "faq", name: ch({ name: "faq", emoji: "❓" }), readOnly: true });
  if (pings.length) start.push({ key: "roles", name: ch({ name: "roles", emoji: "🎭" }), readOnly: true, topic: "Pick your notification roles." });

  type Cat = Omit<NonNullable<BlueprintInput["categories"]>[number], "channels"> & { channels: NonNullable<BlueprintInput["channels"]> };
  const categories: Cat[] = [{ key: "cat_start", name: catName("👋", "Start Here"), channels: start }];
  const dropChannel = (c: ArchChannel) =>
    (ex.has("memes") && /meme/.test(c.name)) || (ex.has("media") && /clip|media|art/.test(c.name)) || (ex.has("suggestions") && /suggest|idea|feature-request/.test(c.name)) || (ex.has("events") && /event/.test(c.name));
  for (const s of a.sections) {
    if (ex.has("voice") && s.key === "voice") continue;
    const chans = s.channels.filter((c) => !(ex.has("voice") && c.type === "voice") && !dropChannel(c)).map((c) => ({
      key: c.key, name: ch(c), type: c.type, topic: c.topic, readOnly: c.readOnly, slowmode: c.slowmode, userLimit: c.userLimit,
      ...(c.staffOnly ? { private: true, visibleTo: [modKey, ...staffKeys] } : {}),
    }));
    if (!chans.length) continue;
    categories.push({ key: `cat_${s.key}`, name: catName(s.emoji, s.name), channels: chans, ...(s.visibleTo ? { private: true, visibleTo: [...s.visibleTo, modKey] } : s.staffOnly ? { private: true, visibleTo: [modKey] } : {}) });
  }

  // Requested sections (with their channels) and loose channels.
  const findCat = (n: string) => categories.find((c) => normaliseName(c.name).replace(/[^a-z0-9]/g, "").includes(normaliseName(n).replace(/[^a-z0-9]/g, "")));
  for (const s of req.sections) {
    if (findCat(s.name)) continue;
    const isPrivate = req.private.some((p) => normaliseName(p).includes(normaliseName(s.name)));
    categories.push({ key: `cat_req_${normaliseName(s.name).replace(/[^a-z0-9]+/g, "_")}`, name: catName("📁", s.name.replace(/\b\w/g, (c) => c.toUpperCase())), channels: [], ...(isPrivate ? { private: true, visibleTo: [modKey] } : {}) });
  }
  const has = (n: string) => categories.some((c) => c.channels.some((x) => normaliseName(x.name).replace(/[^a-z0-9]/g, "").includes(normaliseName(n).replace(/[^a-z0-9]/g, ""))));
  for (const c of req.channels) {
    if (has(c.name)) continue;
    const slug = c.type === "voice" ? c.name.replace(/\b\w/g, (x) => x.toUpperCase()) : c.name.toLowerCase().replace(/\s+/g, "-");
    const target = (c.section ? findCat(c.section) : undefined)
      ?? (() => { const hint = SECTION_HINTS.find(([re]) => re.test(c.name) || (c.type === "voice" && re.source.startsWith("vc")))?.[1] ?? []; return categories.find((cat) => hint.some((h) => cat.key === `cat_${h}`)); })()
      ?? categories.find((cat) => cat.key === "cat_community") ?? categories[1] ?? categories[0];
    target.channels.push({ name: c.type === "voice" ? `${useEmoji ? "🔊 " : ""}${slug}` : (useEmoji ? `💬┃${slug}` : slug), type: c.type === "announcement" ? "announcement" : c.type, ...(req.private.some((p) => normaliseName(p).includes(normaliseName(c.name))) ? { private: true, visibleTo: [modKey] } : {}) });
  }
  // A requested section with no channels gets a chat so it isn't empty.
  for (const cat of categories) if (!cat.channels.length) cat.channels.push({ name: useEmoji ? `💬┃${normaliseName(cat.name.replace(/^\S+\s/, "")).replace(/[^a-z0-9]+/g, "-")}` : normaliseName(cat.name).replace(/[^a-z0-9]+/g, "-") });

  // ── tickets ──
  const ticketsOn = !ex.has("tickets");
  const panels = ticketsOn ? a.panels.filter((p) => !(ex.has("applications") && p.key === "apps")).map((p) => ({ ...p, tickets: [...p.tickets] })) : [];
  if (ticketsOn) {
    if (!panels.length) panels.push({ ...ARCHETYPES.find((x) => x.key === "community")!.panels[0], tickets: [] });
    for (const want of req.tickets) {
      const all = panels.flatMap((p) => p.tickets);
      if (all.some((x) => normaliseName(x.label).includes(normaliseName(want)) || normaliseName(want).includes(normaliseName(x.label)))) continue;
      const t = ticketFromLabel(want);
      const target = /appl|whitelist|recruit|hiring|tryout/i.test(want) ? panels.find((p) => p.key === "apps") ?? panels[0] : panels[0];
      target.tickets.unshift(t);
    }
    for (const p of panels) p.tickets = p.tickets.slice(0, 25);
    categories.push({ key: "cat_support", name: catName("🎫", "Support"), channels: panels.map((p) => ({ key: p.channel.key, name: ch(p.channel), readOnly: true, topic: p.channel.topic })) });
    categories.push({ key: "cat_tickets", name: useEmoji ? "📨 OPEN TICKETS" : "Open Tickets", private: true, visibleTo: [modKey, ...staffKeys], channels: [] });
  }

  // ── staff ──
  if (!ex.has("staff")) categories.push({ key: "cat_staff", name: catName("🛡️", "Staff"), private: true, visibleTo: [modKey, ...staffKeys], channels: [
    { key: "staff_chat", name: ch({ name: "staff-chat", emoji: "🛡️" }) },
    { key: "staff_announcements", name: ch({ name: "staff-announcements", emoji: "📌" }), readOnly: true, writableBy: ["admin"] },
    { key: "mod_log", name: ch({ name: "mod-log", emoji: "📋" }), readOnly: true, writableBy: [] },
    { key: "security_log", name: ch({ name: "security-log", emoji: "🚨" }), readOnly: true, writableBy: [] },
    ...(ticketsOn ? [{ key: "transcripts", name: ch({ name: "ticket-transcripts", emoji: "🗂️" }), readOnly: true, writableBy: [] }] : []),
    { key: "appeals", name: ch({ name: "appeals", emoji: "⚖️" }), readOnly: true, writableBy: [] },
    ...(ex.has("voice") ? [] : [{ key: "staff_vc", name: `${useEmoji ? "🔒 " : ""}Staff Meeting`, type: "voice" as const }]),
  ] });

  // ── features ──
  const rules = ["**Be respectful.** No harassment, hate speech or discrimination.", "**No spam** — including mass mentions and unsolicited ads.", "**Keep it safe for work.**", "**Use channels for their purpose.**", ...a.rules, "**Follow Discord's Terms of Service.**", "**Staff decisions are final** — appeal through a ticket, not in public."];
  const features: NonNullable<BlueprintInput["features"]> = {
    welcome: { channel: "welcome", title: `Welcome to ${name}!`, dm: welcomeDm(req, a, verification, ticketsOn), message: a.tone === "professional" ? "Welcome {user.mention} — please read the rules and open a ticket if you need anything." : "Hey {user.mention}, welcome! You're member **#{server.members}**.\n\n📜 Read the rules\n🎭 Grab your roles\n💬 Say hi!" },
    autoroles: verification ? [] : ["member"],
    moderation: { preset: a.tone === "professional" ? "strict" : "balanced", logChannel: ex.has("staff") ? undefined : "mod_log", modRoles: [modKey, "admin"], appealsChannel: ex.has("staff") ? undefined : "appeals" },
    security: { sensitivity: "medium", logChannel: ex.has("staff") ? undefined : "security_log", alertRoles: [modKey, "admin"] },
    messages: [{ channel: "rules", embed: { title: `📜 ${name} — Rules`, description: rules.map((x, n) => `**${n + 1}.** ${x}`).join("\n"), footer: "Breaking the rules can lead to warnings, timeouts or bans." } }],
  };
  if (verification) features.verification = { mode: "oauth", channel: "verify", verifiedRole: "member", message: `Welcome to **${name}**! Press **Verify** to unlock the server.` };
  if (!ex.has("faq")) features.messages!.push({ channel: "faq", embed: { title: "❓ FAQ", description: [...a.faq, ["How do I contact staff?", ticketsOn ? "Open a ticket in the Support section — staff won't DM you first." : "Message a moderator."]].map(([q2, ans]) => `**${q2}**\n${ans}`).join("\n\n") } });
  for (const p of a.posts) if (start.some((c) => c.key === p.channel) || categories.some((c) => c.channels.some((x) => x.key === p.channel))) features.messages!.push({ channel: p.channel, embed: { title: p.title, description: p.body } });
  if (ticketsOn) features.tickets = panels.map((p) => ({
    name: p.name, channel: p.channel.key, title: p.title, description: p.description, parentCategory: "cat_tickets", transcriptChannel: ex.has("staff") ? undefined : "transcripts",
    staffRoles: [modKey, ...staffKeys].filter((k, i, arr) => arr.indexOf(k) === i),
    categories: p.tickets.map((t) => ({ label: t.label, emoji: t.emoji, description: t.description, staffRoles: t.staff?.filter((k) => k === "admin" || roles.some((r) => r.key === k)), questions: t.questions?.slice(0, 5).map((x) => ({ label: x.label.slice(0, 45), placeholder: x.placeholder, long: x.long, required: x.required ?? true })) })),
  }));
  if (pings.length) features.roleMenus = [{ name: "Notifications", channel: "roles", style: "buttons", mode: "toggle", title: "🔔 Notifications", description: "Choose which pings you want.", options: pings.map((p) => ({ role: p.key, label: p.label, emoji: p.emoji })) }];
  if (a.features.includes("leveling") && !ex.has("leveling")) { features.leveling = { enabled: true }; features.achievements = { enabled: true }; }
  if (a.features.includes("economy") && !ex.has("economy")) features.economy = { enabled: true };
  if (ticketsOn && !ex.has("staff")) features.automations = [{ name: "New ticket alert", description: "Tell staff when a ticket opens.", definition: { trigger: { type: "ticket_opened" }, steps: [{ kind: "action", id: "a1", action: { type: "send_message", channelId: "ref:chan:staff_chat", message: { content: "🎫 New ticket from {user} → {channel}" } } }], cooldownSeconds: 0 } } as never];

  const blueprint = blueprintSchema.parse({
    name, description: `${a.label}${req.topics.length ? ` · ${req.topics.join(", ")}` : ""}`,
    theme: { primaryColor: a.color, namingStyle: useEmoji ? "emoji┃name" : "plain", tone: a.tone },
    notifications: "mentions",
    verificationLevel: verification ? "medium" : "low", roles, categories, features,
    identity: { name: req.name, icon: req.icon === "keep" ? undefined : req.icon ?? "generate" },
  } satisfies BlueprintInput);
  const checks = checkRequirements(blueprint, req);
  return { blueprint, archetype: a, requirements: req, checks, reply: describeDesign(blueprint, a, checks, panels.flatMap((p) => p.tickets.map((t) => t.label))) };
}

/** Verifies the design contains everything asked for (and nothing excluded). */
export function checkRequirements(bp: Blueprint, req: Requirements): RequirementCheck[] {
  const flat = (s: string) => normaliseName(s).replace(/[^a-z0-9]/g, "");
  const channels = bp.categories.flatMap((c) => c.channels.map((x) => flat(x.name)));
  const cats = bp.categories.map((c) => flat(c.name));
  const roleNames = bp.roles.map((r) => flat(r.name));
  const tickets = (bp.features.tickets ?? []).flatMap((p) => p.categories.map((c) => flat(c.label)));
  const out: RequirementCheck[] = [];
  if (req.name) out.push({ label: `Named “${req.name}”`, ok: bp.name === req.name });
  for (const c of req.channels) out.push({ label: `${c.type === "voice" ? "🔊" : "#"}${c.name}`, ok: channels.some((x) => x.includes(flat(c.name))) });
  for (const s of req.sections) out.push({ label: `${s.name} section`, ok: cats.some((x) => x.includes(flat(s.name))) });
  for (const r of req.roles) out.push({ label: `@${r} role`, ok: roleNames.some((x) => x.replace(/s$/, "") === flat(r).replace(/s$/, "") || x.startsWith(flat(r).replace(/s$/, ""))) });
  for (const t of req.tickets) out.push({ label: `${t} tickets`, ok: tickets.some((x) => x.includes(flat(t)) || flat(t).includes(x)) });
  for (const e of req.exclude) {
    const ok = e === "voice" ? !bp.categories.some((c) => c.channels.some((x) => x.type === "voice")) : e === "tickets" ? !bp.features.tickets?.length : e === "verification" ? !bp.features.verification : e === "emoji" ? !bp.categories.some((c) => /\p{Extended_Pictographic}/u.test(c.name)) : e === "memes" ? !channels.some((x) => x.includes("meme")) : true;
    out.push({ label: `No ${e}`, ok });
  }
  return out;
}

function describeDesign(bp: Blueprint, a: Archetype, checks: RequirementCheck[], tickets: string[]): string {
  const chans = bp.categories.reduce((n, c) => n + c.channels.length, 0);
  const lines = [
    `Here's **${bp.name}**, designed as a **${a.label.toLowerCase()}**.`,
    "",
    `• **${bp.categories.length} sections · ${chans} channels · ${bp.roles.length} roles**`,
    `• Sections: ${bp.categories.filter((c) => c.key !== "cat_tickets").map((c) => c.name.replace(/^[^\p{L}\p{N}]+/u, "")).join(" → ")}`,
    tickets.length ? `• Ticket types: ${tickets.join(", ")}` : "• No ticket system",
    `• Staff roles: ${bp.roles.filter((r) => ["admin", "manager", "moderator", "support"].includes(r.preset ?? "")).map((r) => r.name).join(", ")}`,
  ];
  if (checks.length) lines.push("", "**Your requests:**", ...checks.map((c) => `${c.ok ? "✅" : "⚠️"} ${c.label}`));
  lines.push("", "Tell me what to change (e.g. *“add a #giveaways channel”*, *“no voice channels”*, *“add tickets for refunds”*) or approve it to build.");
  return lines.join("\n");
}

/** Merges AI-understood requirements into the regex ones (union; AI never removes what the user literally said). */
export function mergeRequirements(base: Requirements, more: Partial<Requirements>): Requirements {
  const uniq = <T>(xs: T[], key: (x: T) => string) => xs.filter((x, i) => xs.findIndex((y) => key(y) === key(x)) === i);
  const n = (s: string) => normaliseName(s);
  return {
    name: base.name ?? more.name,
    archetype: more.archetype && archetype(more.archetype) ? more.archetype : base.archetype,
    topics: uniq([...base.topics, ...(more.topics ?? [])], n),
    channels: uniq([...base.channels, ...(more.channels ?? [])], (c) => n(c.name)),
    sections: uniq([...base.sections, ...(more.sections ?? [])], (s) => n(s.name)),
    roles: uniq([...base.roles, ...(more.roles ?? [])], n),
    tickets: uniq([...base.tickets, ...(more.tickets ?? [])], n),
    exclude: [...new Set([...base.exclude, ...(more.exclude ?? [])])],
    emoji: base.emoji ?? more.emoji,
    private: uniq([...base.private, ...(more.private ?? [])], n),
    welcomeDm: more.welcomeDm?.trim() || base.welcomeDm,
    icon: more.icon ?? base.icon,
  };
}

/** Offline: request text → full design. */
export function designFromRequest(request: string, opts: { serverName?: string; existingNames?: string[] } = {}): DesignResult {
  const req = extractRequirements(request);
  if (opts.existingNames?.length && !ARCHETYPES.some((x) => x.key === req.archetype && x.match.some((re) => re.test(request)))) req.archetype = detectArchetype(`${request} ${opts.existingNames.join(" ")}`).key;
  return designServer(req, opts);
}

/** A short, friendly first DM — the AI's version if it wrote one, otherwise one that fits the kind of server. */
export function welcomeDm(req: Pick<Requirements, "welcomeDm">, a: Pick<Archetype, "key" | "label" | "tone">, verification: boolean, tickets: boolean): string {
  const next = verification ? "Press **Verify** in #verify to unlock everything." : "Start with #rules, then say hi!";
  if (req.welcomeDm && req.welcomeDm.length >= 20) {
    const body = req.welcomeDm.replace(/\s+$/, "").slice(0, 400);
    return /verify/i.test(body) || !verification ? body : `${body}\n\n${next}`;
  }
  const about: Record<string, string> = {
    shop: "Browse the store, and if anything goes wrong with an order our team is a ticket away.",
    minecraft: "Grab the server IP from the info channels and come build with us.",
    fivem: "Read the city rules before you jump in — and have fun out there.",
    esports: "Follow the team, catch the match schedule and cheer us on.",
    crypto: "Stay safe: staff will never DM you first or ask for your wallet keys.",
    saas: "Find docs, updates and help from the team and community here.",
    agency: "Questions about a project? Our team is a ticket away.",
    art: "Share your work, get feedback and find commissions.",
    music: "Share your tracks, get feedback and find people to make music with.",
    creator: "Catch every upload and stream, and hang out with the community.",
    developer: "Share projects, ask questions and help each other out.",
    education: "Find study groups, resources and people to learn with.",
    roleplay: "Read the lore and rules, then make your character.",
  };
  const line = about[a.key] ?? (a.tone === "professional" ? "We're glad you're here." : "Make yourself at home!");
  return `👋 Welcome to **{server}**, {user.name}!\n${line}${tickets ? "\n\nNeed help? Open a ticket any time." : ""}\n\n${next}`;
}
