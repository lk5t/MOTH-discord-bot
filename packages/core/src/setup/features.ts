import type { GuildConfig } from "../guild-config.js";

/**
 * Every MOTH feature as a simple on/off switch. Turning one on runs its packs
 * (creating any channels/roles it needs) and applies `on`; turning it off
 * applies `off`. Pure + browser-safe: the dashboard renders this list.
 */
export interface FeatureDef {
  key: string;
  name: string;
  icon: string;
  description: string;
  category: "Protection" | "Welcome & members" | "Community" | "Engagement" | "Support" | "Only on MOTH" | "Automation";
  isOn(c: GuildConfig): boolean;
  /** Setup packs that create what the feature needs (channels, roles, panels). */
  packs?: string[];
  on?(c: GuildConfig): Partial<Record<keyof GuildConfig, unknown>>;
  off(c: GuildConfig): Partial<Record<keyof GuildConfig, unknown>>;
  /** Where its detailed settings live: "section" or "section#tab". */
  settings: string;
  /** Shown under the switch when on — what to tell members. */
  hint?: string;
  /** false = nothing to switch, only settings (e.g. lists like channel rules). */
  toggle?: boolean;
}

export const FEATURES: FeatureDef[] = [
  // Protection
  { key: "automod", name: "Auto-moderation", icon: "🧹", category: "Protection", description: "Removes spam, mass mentions, invite links and duplicate messages automatically.", isOn: (c) => c.automod.enabled, on: () => ({ automod: { enabled: true } }), off: () => ({ automod: { enabled: false } }), settings: "moderation" },
  { key: "antiraid", name: "Raid & nuke protection", icon: "🛡️", category: "Protection", description: "Spots join floods and mass deletions and responds gently — staff are alerted, suspicious joiners paused.", isOn: (c) => c.security.enabled && c.security.antiNuke.enabled, on: (c) => ({ security: { enabled: true, antiNuke: { ...c.security.antiNuke, enabled: true } } }), off: () => ({ security: { enabled: false } }), settings: "security" },
  { key: "scam", name: "Scam link radar", icon: "🎣", category: "Protection", description: "Deletes phishing and fake-Nitro links using a daily-updated list of known scam sites plus look-alike detection.", isOn: (c) => c.security.enabled && c.security.scam.enabled, on: (c) => ({ security: { enabled: true, scam: { ...c.security.scam, enabled: true } } }), off: (c) => ({ security: { scam: { ...c.security.scam, enabled: false } } }), settings: "security" },
  { key: "impersonation", name: "Impersonation guard", icon: "🎭", category: "Protection", description: "Renames members who copy a staff member's name or call themselves admin/moderator.", isOn: (c) => c.security.enabled && c.security.impersonation !== "off", on: () => ({ security: { enabled: true, impersonation: "rename" } }), off: () => ({ security: { impersonation: "off" } }), settings: "security" },
  { key: "reputation", name: "Reputation", icon: "💎", category: "Protection", description: "Trust grows with time and activity: regulars skip strict filters, brand-new accounts can't post links yet. /reputation shows a score.", isOn: (c) => c.reputation.enabled, on: () => ({ reputation: { enabled: true } }), off: () => ({ reputation: { enabled: false } }), settings: "security" },
  { key: "logs", name: "Server logs", icon: "📋", category: "Protection", description: "Logs deleted & edited messages, joins, leaves, role and channel changes — with who did it.", isOn: (c) => c.logging.enabled && !!(c.general.logChannelId || c.logging.messageChannelId), packs: ["logs"], off: () => ({ logging: { enabled: false } }), settings: "tools" },
  { key: "verification", name: "Verification gate", icon: "✅", category: "Protection", toggle: false, description: "Always on: new members see only #verify until they verify with Discord — which also backs them up so you can pull them back later. Every new channel is locked automatically.", isOn: (c) => c.verification.enabled, packs: ["verification"], off: () => ({}), settings: "security" },
  // Welcome & members
  { key: "welcome", name: "Welcome messages", icon: "👋", category: "Welcome & members", description: "Greets new members with a welcome card and gives them the Member role.", isOn: (c) => c.welcome.enabled, packs: ["welcome"], off: () => ({ welcome: { enabled: false }, goodbye: { enabled: false } }), settings: "automation" },
  { key: "restoreRoles", name: "Roles back on rejoin", icon: "🔁", category: "Welcome & members", description: "Members who leave and come back get their roles back (never staff roles).", isOn: (c) => c.autopilot.enabled && c.autopilot.restoreRoles, on: (c) => ({ autopilot: { ...c.autopilot, enabled: true, restoreRoles: true } }), off: (c) => ({ autopilot: { ...c.autopilot, restoreRoles: false } }), settings: "setup" },
  { key: "invites", name: "Invite tracking", icon: "🔗", category: "Welcome & members", description: "Records which invite each member used. /invites leaderboard shows top inviters.", isOn: (c) => c.logging.inviteTracking, on: () => ({ logging: { inviteTracking: true } }), off: () => ({ logging: { inviteTracking: false } }), settings: "tools" },
  // Community
  { key: "leveling", name: "Levels & rank cards", icon: "🏆", category: "Community", description: "Members earn XP for chatting and voice. /rank shows a rank card image.", isOn: (c) => c.leveling.enabled, on: () => ({ leveling: { enabled: true }, cards: { rank: true } }), off: () => ({ leveling: { enabled: false } }), settings: "settings" },
  { key: "suggestions", name: "Suggestions", icon: "💡", category: "Community", description: "Members post ideas in #suggestions, everyone votes, staff approve or deny.", isOn: (c) => c.suggestions.enabled, packs: ["suggestions"], off: () => ({ suggestions: { enabled: false } }), settings: "tools", hint: "Members just type an idea in #suggestions." },
  { key: "starboard", name: "Starboard", icon: "⭐", category: "Community", description: "Messages that get 3+ ⭐ are reposted to #starboard.", isOn: (c) => c.starboard.enabled, packs: ["starboard"], off: () => ({ starboard: { enabled: false } }), settings: "tools" },
  { key: "voice", name: "Join-to-create voice", icon: "🔊", category: "Community", description: "Join “➕ Create a room” to get your own voice channel; it disappears when empty.", isOn: (c) => c.tempVoice.enabled, packs: ["voice"], off: () => ({ tempVoice: { enabled: false } }), settings: "tools" },
  { key: "channelRules", name: "Channel rules", icon: "📐", category: "Community", toggle: false, description: "Media-only galleries, auto-threads, auto-publish, auto-react and post limits for specific channels.", isOn: (c) => c.channelRules.length > 0, off: () => ({}), settings: "tools" },
  { key: "sticky", name: "Sticky messages", icon: "📌", category: "Community", toggle: false, description: "A message that always stays at the bottom of a channel — rules, formats, links.", isOn: (c) => c.sticky.length > 0, off: () => ({}), settings: "tools" },
  { key: "stats", name: "Live stats channels", icon: "📊", category: "Community", description: "Member and boost counters at the top of the server.", isOn: (c) => c.statsChannels.length > 0, packs: ["stats"], off: () => ({ statsChannels: [] }), settings: "tools" },
  // Engagement
  { key: "cards", name: "Image cards", icon: "🖼️", category: "Engagement", description: "Generated images for welcomes, level-ups, /rank, /leaderboard and /server in your server's colours.", isOn: (c) => c.cards.rank || c.cards.welcome, on: () => ({ cards: { rank: true, welcome: true } }), off: () => ({ cards: { rank: false, welcome: false } }), settings: "bot" },
  { key: "economy", name: "Economy & daily rewards", icon: "🪙", category: "Engagement", description: "Coins for chatting, /daily streaks and a role shop.", isOn: (c) => c.economy.enabled, on: () => ({ economy: { enabled: true } }), off: () => ({ economy: { enabled: false } }), settings: "settings" },
  { key: "achievements", name: "Achievements", icon: "🎖️", category: "Engagement", description: "Badges for milestones, shown on /profile.", isOn: (c) => c.achievements.enabled, on: () => ({ achievements: { enabled: true } }), off: () => ({ achievements: { enabled: false } }), settings: "settings" },
  { key: "counting", name: "Counting channel", icon: "🔢", category: "Engagement", description: "A #counting channel game with a record score.", isOn: (c) => c.counting.enabled, packs: ["counting"], off: () => ({ counting: { enabled: false } }), settings: "bot" },
  { key: "bump", name: "Bump reminders", icon: "🔔", category: "Engagement", description: "Thanks Disboard bumpers and reminds everyone 2 hours later.", isOn: (c) => c.bump.enabled, on: () => ({ bump: { enabled: true } }), off: () => ({ bump: { enabled: false } }), settings: "bot" },
  { key: "giveaways", name: "Giveaways & polls", icon: "🎉", category: "Engagement", description: "/giveaway and /poll for staff.", isOn: (c) => c.community.giveawaysEnabled || c.community.pollsEnabled, on: () => ({ community: { giveawaysEnabled: true, pollsEnabled: true } }), off: () => ({ community: { giveawaysEnabled: false, pollsEnabled: false } }), settings: "settings" },
  { key: "ai", name: "AI chat for members", icon: "✨", category: "Engagement", description: "Members can /ask MOTH or @mention it. Uses your AI setup.", isOn: (c) => c.ai.enabled, on: () => ({ ai: { enabled: true } }), off: () => ({ ai: { enabled: false } }), settings: "ai" },
  // Support
  { key: "tickets", name: "Support tickets", icon: "🎫", category: "Support", description: "An #open-a-ticket panel opens private channels with staff, with transcripts.", isOn: (c) => c.tickets.enabled, packs: ["support"], off: () => ({ tickets: { enabled: false } }), settings: "tickets" },
  { key: "modmail", name: "Modmail", icon: "📨", category: "Support", description: "Members DM MOTH to reach staff; each conversation becomes a private thread.", isOn: (c) => c.modmail.enabled, packs: ["modmail"], off: () => ({ modmail: { enabled: false } }), settings: "bot", hint: "Tell members: “DM @MOTH to contact staff”." },
  { key: "ticketAI", name: "AI ticket assistant", icon: "🤖", category: "Support", description: "Answers members in their ticket while staff are away, using your rules, FAQ and past answers — and steps aside the moment staff reply. Learns from every ticket staff solve.", isOn: (c) => c.tickets.aiAssist, on: () => ({ tickets: { aiAssist: true, aiLearn: true } }), off: () => ({ tickets: { aiAssist: false } }), settings: "tickets", hint: "Add prices, links and policies under Tickets → AI assistant so it answers accurately." },
  // Things Discord can't do
  { key: "ghostPings", name: "Ghost-ping catcher", icon: "👻", category: "Only on MOTH", description: "Someone pings and deletes it? MOTH says who and what it said, so nobody's left wondering.", isOn: (c) => c.smart.ghostPings, on: () => ({ smart: { ghostPings: true } }), off: () => ({ smart: { ghostPings: false } }), settings: "features" },
  { key: "smartAnswers", name: "Instant answers", icon: "⚡", category: "Only on MOTH", description: "In help channels, questions staff have answered before get answered instantly — from what MOTH learned in tickets.", isOn: (c) => c.smart.answers, on: () => ({ smart: { answers: true } }), off: () => ({ smart: { answers: false } }), settings: "tickets" },
  { key: "translate", name: "Translate any message", icon: "🌍", category: "Only on MOTH", description: "Right-click a message → Apps → Translate: shows it in your own Discord language, only to you.", isOn: (c) => c.smart.translate, on: () => ({ smart: { translate: true } }), off: () => ({ smart: { translate: false } }), settings: "ai", hint: "Right-click a message → Apps → Translate." },
  { key: "catchup", name: "Catch me up", icon: "📬", category: "Only on MOTH", description: "/catchup summarises what you missed since your last message — or right-click any message → Catch me up from here.", isOn: (c) => c.smart.catchup, on: () => ({ smart: { catchup: true } }), off: () => ({ smart: { catchup: false } }), settings: "ai", hint: "Type /catchup in a busy channel." },
  // Automation
  { key: "autopilot", name: "Autopilot", icon: "🤖", category: "Automation", description: "Keeps the layout organised, locks new channels behind verification and repairs deleted panels and log channels.", isOn: (c) => c.autopilot.enabled, on: (c) => ({ autopilot: { ...c.autopilot, enabled: true } }), off: (c) => ({ autopilot: { ...c.autopilot, enabled: false } }), settings: "setup" },
  { key: "backups", name: "Daily backups", icon: "💾", category: "Automation", description: "Backs up roles, channels, permissions and settings every night.", isOn: (c) => c.backups.autoDaily, on: () => ({ backups: { autoDaily: true } }), off: () => ({ backups: { autoDaily: false } }), settings: "settings" },
];

export const FEATURE_CATEGORIES = [...new Set(FEATURES.map((f) => f.category))];
export const feature = (key: string) => FEATURES.find((f) => f.key === key);

/**
 * Zero-config start: reads a server (name, channel names, size) and picks the
 * packs + features that fit it. Deterministic, no AI needed.
 */
export function recommendSetup(s: { name: string; channelNames: string[]; memberCount: number; voiceChannels: number }): { kind: string; packs: string[]; features: string[]; reasons: string[] } {
  const text = `${s.name} ${s.channelNames.join(" ")}`.toLowerCase();
  const kind = /\b(game|gaming|clan|esports|valorant|minecraft|fortnite|apex|cs2|league|rust|roblox|lfg|squad)\b/.test(text) ? "gaming"
    : /\b(support|help ?desk|customer|product|saas|api|docs|bug)\b/.test(text) ? "support"
    : /\b(stream|youtube|twitch|creator|fans?|clips)\b/.test(text) ? "creator"
    : /\b(study|school|class|homework|university|learn)\b/.test(text) ? "study"
    : "community";
  const packs = ["essentials", "welcome", "verification", "support"];
  const features = ["autopilot", "restoreRoles", "invites", "backups"];
  const reasons = ["Logs, auto-moderation and raid protection for every server", "Welcome card + Member role for newcomers", "Verify with Discord so raids can't get in and members are backed up", "Private support tickets"];
  if (kind !== "support") { packs.push("community"); features.push("leveling"); reasons.push("Suggestions, starboard and levels to keep people chatting"); }
  if (s.voiceChannels > 0 || kind === "gaming") { packs.push("voice"); reasons.push("Join-to-create voice rooms"); }
  if (s.memberCount >= 50) { packs.push("stats"); reasons.push("Live member counter"); }
  if (kind === "gaming" || kind === "creator") { features.push("giveaways"); reasons.push("Giveaways & polls"); }
  return { kind, packs, features, reasons };
}
