import { z } from "zod";

/**
 * Per-guild configuration. Stored as JSONB in `guild_settings.config`, validated
 * on every read and write. Every feature is independently toggleable.
 */

const snowflake = z.string().regex(/^\d{15,22}$/);
const optId = snowflake.nullable().default(null);
const ids = z.array(snowflake).default([]);

export const punishmentAction = z.enum(["none", "delete", "warn", "timeout", "kick", "ban"]);
export type PunishmentAction = z.infer<typeof punishmentAction>;

const filterRule = z.object({
  enabled: z.boolean().default(false),
  action: punishmentAction.default("delete"),
  timeoutMinutes: z.number().int().min(1).max(40320).default(10),
});

export const embedSchema = z.object({
  title: z.string().max(256).optional(),
  description: z.string().max(4096).optional(),
  color: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional(),
  url: z.string().url().optional(),
  thumbnail: z.string().optional(),
  image: z.string().optional(),
  footer: z.string().max(2048).optional(),
  author: z.string().max(256).optional(),
  timestamp: z.boolean().optional(),
  fields: z.array(z.object({ name: z.string().max(256), value: z.string().max(1024), inline: z.boolean().optional() })).max(25).optional(),
});
export type EmbedData = z.infer<typeof embedSchema>;

export const messageTemplateSchema = z.object({
  content: z.string().max(2000).optional(),
  embed: embedSchema.optional(),
});
export type MessageTemplate = z.infer<typeof messageTemplateSchema>;

export const guildConfigSchema = z.object({
  general: z.object({
    locale: z.string().default("en"),
    accentColor: z.string().default("#C9ACFF"),
    automaticAccent: z.boolean().optional(),
    /** Sign MOTH's messages with the server's name and icon. */
    brandFooter: z.boolean().default(true),
    logChannelId: optId,
    modLogChannelId: optId,
    securityLogChannelId: optId,
    timezone: z.string().default("UTC"),
  }).prefault({}),

  welcome: z.object({
    enabled: z.boolean().default(false),
    channelId: optId,
    message: messageTemplateSchema.prefault({
      embed: { title: "Welcome to {server}!", description: "Hey {user.mention}, you're member **#{server.members}**. Make yourself at home.", color: "#DC143C" },
    }),
    dm: z.object({ enabled: z.boolean().default(false), message: messageTemplateSchema.prefault({ embed: { description: "👋 Welcome to **{server}**, {user.name}! Glad you're here — start with the rules, and open a ticket if you ever need help." } }) }).prefault({}),
  }).prefault({}),

  goodbye: z.object({
    enabled: z.boolean().default(false),
    channelId: optId,
    message: messageTemplateSchema.prefault({ content: "**{user.name}** has left {server}. We're now {server.members} members." }),
  }).prefault({}),

  autorole: z.object({
    enabled: z.boolean().default(false),
    roleIds: ids,
    botRoleIds: ids,
    delaySeconds: z.number().int().min(0).max(3600).default(0),
  }).prefault({}),

  verification: z.object({
    enabled: z.boolean().default(false),
    /** Every member must verify before seeing any channel. MOTH sets it up and keeps it enforced. */
    required: z.boolean().default(true),
    /** oauth = "Verify with Discord" sign-in that also backs the member up (join servers for you). */
    mode: z.enum(["button", "captcha", "oauth"]).default("button"),
    channelId: optId,
    verifiedRoleId: optId,
    unverifiedRoleId: optId,
    message: messageTemplateSchema.prefault({
      embed: { title: "Verification", description: "Press the button below to verify and gain access to the server.", color: "#DC143C" },
    }),
  }).prefault({}),

  moderation: z.object({
    enabled: z.boolean().default(true),
    dmOnAction: z.boolean().default(true),
    requireReason: z.boolean().default(false),
    /** Role IDs allowed to use moderation commands in addition to Discord permissions. */
    moderatorRoleIds: ids,
    adminRoleIds: ids,
    warnExpiryDays: z.number().int().min(0).max(3650).default(90),
    appeals: z.object({
      enabled: z.boolean().default(true),
      channelId: optId,
      cooldownDays: z.number().int().min(0).max(365).default(7),
    }).prefault({}),
    escalation: z.array(z.object({
      warnings: z.number().int().min(1).max(100),
      action: z.enum(["timeout", "kick", "ban"]),
      durationMinutes: z.number().int().min(1).max(40320).optional(),
    })).default([
      { warnings: 3, action: "timeout", durationMinutes: 60 },
      { warnings: 5, action: "kick" },
      { warnings: 7, action: "ban" },
    ]),
  }).prefault({}),

  automod: z.object({
    enabled: z.boolean().default(false),
    exemptRoleIds: ids,
    exemptChannelIds: ids,
    spam: filterRule.extend({ maxMessages: z.number().int().min(2).max(50).default(6), perSeconds: z.number().int().min(1).max(120).default(5) }).prefault({ enabled: true, action: "timeout" }),
    duplicates: filterRule.extend({ maxDuplicates: z.number().int().min(2).max(20).default(3), perSeconds: z.number().int().min(5).max(600).default(30) }).prefault({ enabled: true }),
    mentions: filterRule.extend({ maxMentions: z.number().int().min(1).max(100).default(6), blockEveryone: z.boolean().default(true) }).prefault({ enabled: true, action: "timeout" }),
    links: filterRule.extend({ mode: z.enum(["allow-all", "whitelist", "block-all"]).default("allow-all"), allowedDomains: z.array(z.string()).default(["youtube.com", "youtu.be", "twitch.tv", "github.com", "tenor.com"]) }).prefault({}),
    invites: filterRule.extend({ allowOwnGuild: z.boolean().default(true), allowedGuildIds: ids }).prefault({ enabled: true }),
    words: filterRule.extend({ words: z.array(z.string()).default([]), regex: z.array(z.string()).default([]), matchWholeWord: z.boolean().default(true) }).prefault({}),
    caps: filterRule.extend({ percent: z.number().int().min(50).max(100).default(75), minLength: z.number().int().min(5).max(500).default(12) }).prefault({}),
    zalgo: filterRule.prefault({}),
    aiAssist: z.object({
      enabled: z.boolean().default(false),
      /** AI only flags to the mod log by default — it never punishes on its own unless explicitly allowed. */
      autoAct: z.boolean().default(false),
      threshold: z.number().min(0).max(1).default(0.85),
    }).prefault({}),
  }).prefault({}),

  security: z.object({
    enabled: z.boolean().default(true),
    /** Presets tune all thresholds: low = few interventions, paranoid = very aggressive. */
    sensitivity: z.enum(["low", "medium", "high", "paranoid"]).default("medium"),
    joinSpike: z.object({ joins: z.number().int().min(3).max(500).default(15), perSeconds: z.number().int().min(5).max(600).default(30) }).prefault({}),
    minAccountAgeDays: z.number().int().min(0).max(365).default(1),
    suspiciousAction: z.enum(["none", "flag", "timeout", "kick", "ban"]).default("flag"),
    /** alert = raise verification + quarantine only suspicious joiners (nobody else is affected). */
    raidAction: z.enum(["alert", "lockdown", "kick-new", "ban-new"]).default("alert"),
    raidModeMinutes: z.number().int().min(1).max(1440).default(10),
    autoRecover: z.boolean().default(true),
    raiseVerificationOnRaid: z.boolean().default(true),
    alertRoleIds: ids,
    trustedRoleIds: ids,
    lockdownChannelIds: ids,
    /** Scam links: public phishing list + look-alike domains + scam wording. */
    scam: z.object({
      enabled: z.boolean().default(true),
      action: z.enum(["delete", "timeout", "kick", "ban"]).default("timeout"),
      timeoutMinutes: z.number().int().min(1).max(40320).default(60),
      /** Flag members caught posting scams in your other servers on this MOTH. */
      crossServer: z.boolean().default(true),
    }).prefault({}),
    /** Members whose name copies staff or says "admin/moderator/official". */
    impersonation: z.enum(["off", "flag", "rename"]).default("rename"),
    antiNuke: z.object({
      enabled: z.boolean().default(true),
      maxChannelDeletes: z.number().int().min(1).max(50).default(5),
      maxRoleDeletes: z.number().int().min(1).max(50).default(5),
      maxBans: z.number().int().min(1).max(100).default(8),
      perSeconds: z.number().int().min(5).max(600).default(60),
    }).prefault({}),
  }).prefault({}),

  tickets: z.object({
    enabled: z.boolean().default(false),
    maxOpenPerUser: z.number().int().min(1).max(20).default(2),
    transcriptChannelId: optId,
    archiveCategoryId: optId,
    deleteOnClose: z.boolean().default(false),
    deleteDelaySeconds: z.number().int().min(0).max(86400).default(10),
    namingPattern: z.string().default("ticket-{number}"),
    autoCloseHours: z.number().int().min(0).max(720).default(0),
    aiFirstResponse: z.boolean().default(false),
    dmTranscript: z.boolean().default(true),
    /** AI answers the member while staff are away, and steps aside the moment staff reply. */
    aiAssist: z.boolean().default(true),
    /** Learn reusable answers from tickets staff solved. */
    aiLearn: z.boolean().default(true),
    /** Facts the assistant may use: prices, links, policies, how-tos. */
    aiKnowledge: z.string().max(6000).default(""),
    /** Most AI replies per ticket before it hands over to staff. */
    aiMaxReplies: z.number().int().min(1).max(30).default(6),
  }).prefault({}),

  /** Hands-off automations — each one is a single switch. */
  auto: z.object({
    // Protection
    webhookGuard: z.boolean().default(true),
    botAddAlert: z.boolean().default(true),
    everyoneGuard: z.boolean().default(true),
    secretScanner: z.boolean().default(true),
    ipLoggers: z.boolean().default(true),
    shortLinks: z.boolean().default(true),
    copyPasteRaid: z.boolean().default(true),
    altDetector: z.boolean().default(true),
    autoSlowmode: z.boolean().default(true),
    nameCleaner: z.boolean().default(true),
    verifyReminder: z.boolean().default(true),
    unverifiedKick: z.boolean().default(false),
    unverifiedKickHours: z.number().int().min(1).max(720).default(72),
    // Chat
    messagePreviews: z.boolean().default(true),
    linkFixer: z.boolean().default(false),
    crossPostCleaner: z.boolean().default(true),
    autoPublish: z.boolean().default(true),
    forumSolved: z.boolean().default(true),
    afk: z.boolean().default(true),
    eventAnnouncer: z.boolean().default(true),
    eventChannelId: optId,
    boostThanks: z.boolean().default(true),
    // Support
    staffPingGuard: z.boolean().default(true),
    ticketSla: z.boolean().default(true),
    ticketSlaMinutes: z.number().int().min(5).max(1440).default(30),
    ticketAutoAssign: z.boolean().default(false),
    ticketAutoPriority: z.boolean().default(true),
    ticketRating: z.boolean().default(true),
    ticketNudge: z.boolean().default(true),
    // Housekeeping
    weeklyReport: z.boolean().default(true),
    reportChannelId: optId,
    inactiveChannels: z.boolean().default(true),
    inviteCleanup: z.boolean().default(false),
    lonelyVoice: z.boolean().default(false),
  }).prefault({}),

  /** Member backup ("join servers for you") and pulling members into a server. */
  memberBackup: z.object({
    /** Let members back themselves up from a panel even when verification isn't "Verify with Discord". */
    selfBackup: z.boolean().default(true),
    /** Keep each member's roles and nickname in the backup up to date. */
    trackRoles: z.boolean().default(true),
    /** Refresh tokens daily so backups stay usable and withdrawn ones are spotted early. */
    keepFresh: z.boolean().default(true),
    /** DM sent to members after they're pulled in. {user} {server} {from} */
    pullMessage: z.string().max(1500).default("👋 Hey {user}! **{from}** moved to a new home — you've been added to **{server}** so you don't miss a thing."),
  }).prefault({}),

  /** Things Discord doesn't do on its own. */
  smart: z.object({
    /** Call out pings that were deleted straight away. */
    ghostPings: z.boolean().default(true),
    /** Answer questions in help channels from what MOTH knows. */
    answers: z.boolean().default(true),
    /** Help channels to answer in (empty = channels named help/support/questions). */
    answerChannelIds: ids,
    /** "Translate" and "Catch me up" on any message. */
    translate: z.boolean().default(true),
    catchup: z.boolean().default(true),
  }).prefault({}),

  leveling: z.object({
    enabled: z.boolean().default(false),
    xpMin: z.number().int().min(0).max(1000).default(15),
    xpMax: z.number().int().min(0).max(1000).default(25),
    cooldownSeconds: z.number().int().min(0).max(3600).default(60),
    voiceXpPerMinute: z.number().int().min(0).max(100).default(5),
    announce: z.enum(["off", "same-channel", "channel", "dm"]).default("same-channel"),
    announceChannelId: optId,
    announceMessage: z.string().default("🎉 {user.mention} reached **level {level}**!"),
    noXpChannelIds: ids,
    noXpRoleIds: ids,
    multipliers: z.array(z.object({ roleId: snowflake, multiplier: z.number().min(0).max(10) })).default([]),
    rewards: z.array(z.object({ level: z.number().int().min(1).max(1000), roleId: snowflake })).default([]),
    stackRewards: z.boolean().default(true),
  }).prefault({}),

  economy: z.object({
    enabled: z.boolean().default(false),
    currencyName: z.string().default("moth coins"),
    currencyEmoji: z.string().default("🪙"),
    dailyAmount: z.number().int().min(0).max(1_000_000).default(100),
    streakBonus: z.number().int().min(0).max(100_000).default(10),
    maxStreakBonusDays: z.number().int().min(1).max(365).default(14),
    messageReward: z.number().int().min(0).max(1000).default(1),
    shop: z.array(z.object({ id: z.string(), name: z.string(), price: z.number().int().min(0), roleId: snowflake.optional(), description: z.string().optional() })).default([]),
  }).prefault({}),

  achievements: z.object({
    enabled: z.boolean().default(false),
    announce: z.boolean().default(true),
    disabledKeys: z.array(z.string()).default([]),
  }).prefault({}),

  community: z.object({
    giveawaysEnabled: z.boolean().default(true),
    pollsEnabled: z.boolean().default(true),
    milestones: z.object({ enabled: z.boolean().default(false), every: z.number().int().min(10).default(100), channelId: optId, message: z.string().default("🎊 We just hit **{server.members}** members! Thank you all.") }).prefault({}),
    giveawayManagerRoleIds: ids,
  }).prefault({}),

  ai: z.object({
    publicGuide: z.string().max(4000).default(""),
    memoryMinutes: z.number().int().min(0).max(1440).default(30),
    /** Member-facing AI (/ask, @mentions, chat channels). The Architect works regardless. */
    enabled: z.boolean().default(false),
    providerId: z.string().nullable().default(null),
    personality: z.object({
      name: z.string().default("MOTH"),
      tone: z.enum(["professional", "friendly", "playful", "concise", "custom"]).default("friendly"),
      customPrompt: z.string().max(4000).default(""),
    }).prefault({}),
    chatChannelIds: ids,
    respondToMentions: z.boolean().default(true),
    allowedRoleIds: ids,
    maxTokens: z.number().int().min(64).max(8192).default(800),
    dailyRequestLimitPerUser: z.number().int().min(0).max(10_000).default(50),
    supportAutoReply: z.boolean().default(false),
  }).prefault({}),

  /** The bot's own presence in this server. */
  bot: z.object({
    /** Nickname MOTH uses in this server (empty = its username). */
    nickname: z.string().max(32).default(""),
  }).prefault({}),

  /** Image cards for level-ups/rank and welcomes. */
  cards: z.object({
    images: z.boolean().default(false),
    rank: z.boolean().default(true),
    welcome: z.boolean().default(true),
    accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#DC143C"),
    welcomeText: z.string().max(80).default("Welcome to {server}"),
  }).prefault({}),

  /** Reminds bumpers when the server can be bumped again (Disboard). */
  bump: z.object({
    enabled: z.boolean().default(false),
    roleId: optId,
    message: z.string().max(500).default("⏰ The server can be bumped again — use `/bump`!"),
    thank: z.boolean().default(true),
  }).prefault({}),

  counting: z.object({
    enabled: z.boolean().default(false),
    channelId: optId,
    /** Members can't count twice in a row. */
    alternate: z.boolean().default(true),
    resetOnMistake: z.boolean().default(true),
  }).prefault({}),

  /** DM MOTH to reach staff privately. */
  modmail: z.object({
    enabled: z.boolean().default(false),
    /** Staff-only text channel where a thread is opened per member. */
    channelId: optId,
    staffRoleIds: ids,
    pingRoleIds: ids,
    greeting: z.string().max(1000).default("Thanks for reaching out — the staff team has your message and will reply here."),
    anonymousStaff: z.boolean().default(false),
  }).prefault({}),

  /** Trust score per member from age, activity and history. */
  reputation: z.object({
    enabled: z.boolean().default(true),
    /** Trusted members skip link/caps/duplicate filters. */
    trustedSkipFilters: z.boolean().default(true),
    /** Brand-new members can't post links until they've earned a little trust. */
    limitNewMembers: z.boolean().default(true),
    /** Give this role automatically once a member is trusted. */
    trustedRoleId: optId,
    trustedAt: z.number().int().min(40).max(100).default(70),
  }).prefault({}),

  /** Hands-free maintenance: keeps the server organised, locked and repaired without anyone pressing buttons. */
  autopilot: z.object({
    enabled: z.boolean().default(true),
    /** Keep categories (Start Here first … staff last) and channels in order, including ones added later. */
    organiseLayout: z.boolean().default(true),
    /** With verification on, new channels are hidden from unverified members automatically. */
    gateNewChannels: z.boolean().default(true),
    /** Re-post deleted verification/ticket/role-menu panels, recreate deleted log channels, drop dead config. */
    repair: z.boolean().default(true),
    /** Give members their roles back when they leave and rejoin (never admin/mod-level roles). */
    restoreRoles: z.boolean().default(true),
    /** Strip characters people use to hoist themselves to the top of the member list (e.g. "!!!name"). */
    dehoist: z.boolean().default(false),
    /** Post a one-click setup prompt when MOTH joins a server. */
    setupPrompt: z.boolean().default(true),
  }).prefault({}),

  /** Server event logs (message edits/deletes, members, roles, channels, voice, invites). */
  logging: z.object({
    enabled: z.boolean().default(false),
    /** Falls back to general.logChannelId when a per-category channel is not set. */
    messageChannelId: optId,
    memberChannelId: optId,
    serverChannelId: optId,
    voiceChannelId: optId,
    events: z.object({
      messageDelete: z.boolean().default(true),
      messageEdit: z.boolean().default(true),
      bulkDelete: z.boolean().default(true),
      memberJoin: z.boolean().default(true),
      memberLeave: z.boolean().default(true),
      memberRoles: z.boolean().default(true),
      nickname: z.boolean().default(true),
      channels: z.boolean().default(true),
      roles: z.boolean().default(true),
      voice: z.boolean().default(false),
      invites: z.boolean().default(true),
      bans: z.boolean().default(true),
    }).prefault({}),
    /** Track which invite each member used to join. */
    inviteTracking: z.boolean().default(true),
    ignoredChannelIds: ids,
    ignoreBots: z.boolean().default(true),
  }).prefault({}),

  /** Join-to-create voice channels. */
  tempVoice: z.object({
    enabled: z.boolean().default(false),
    hubChannelIds: ids,
    /** Category for created channels; defaults to the hub's category. */
    categoryId: optId,
    nameTemplate: z.string().max(100).default("{user}'s room"),
    defaultLimit: z.number().int().min(0).max(99).default(0),
    /** Post a control panel (lock, hide, rename, limit, claim) in the channel's chat. */
    controlPanel: z.boolean().default(true),
  }).prefault({}),

  suggestions: z.object({
    enabled: z.boolean().default(false),
    channelId: optId,
    /** Messages typed in the suggestion channel are turned into suggestions automatically. */
    convertMessages: z.boolean().default(true),
    autoThread: z.boolean().default(true),
    anonymous: z.boolean().default(false),
    staffRoleIds: ids,
    /** Where approved/denied suggestions are reposted (optional). */
    reviewedChannelId: optId,
    dmAuthor: z.boolean().default(true),
  }).prefault({}),

  starboard: z.object({
    enabled: z.boolean().default(false),
    channelId: optId,
    emoji: z.string().default("⭐"),
    threshold: z.number().int().min(1).max(100).default(3),
    ignoredChannelIds: ids,
    allowSelfStar: z.boolean().default(false),
  }).prefault({}),

  /** Per-channel behaviour rules. */
  channelRules: z.array(z.object({
    channelId: snowflake,
    /** Delete messages without an attachment or link. */
    mediaOnly: z.boolean().default(false),
    /** Create a thread on every new message. */
    autoThread: z.boolean().default(false),
    threadName: z.string().max(100).default("{user.name}'s thread"),
    /** Publish messages in announcement channels automatically. */
    autoPublish: z.boolean().default(false),
    autoReact: z.array(z.string()).max(5).default([]),
    /** Delete messages after N seconds (0 = keep). */
    deleteAfterSeconds: z.number().int().min(0).max(86_400).default(0),
    /** Only one message per member per N minutes (0 = off). */
    oneMessagePerMinutes: z.number().int().min(0).max(10_080).default(0),
  })).max(50).default([]),

  /** Messages that stay at the bottom of a channel. */
  sticky: z.array(z.object({
    channelId: snowflake,
    message: messageTemplateSchema,
    /** Re-post after this many new messages. */
    every: z.number().int().min(1).max(50).default(4),
  })).max(25).default([]),

  /** Voice/text channels whose names show live server stats. */
  statsChannels: z.array(z.object({
    channelId: snowflake,
    /** Placeholders: {members} {humans} {bots} {boosts} {online} {channels} {roles} */
    template: z.string().max(100),
  })).max(10).default([]),

  backups: z.object({
    autoDaily: z.boolean().default(true),
    keep: z.number().int().min(1).max(100).default(14),
  }).prefault({}),

  dashboard: z.object({
    /** Role-based dashboard access granted to non-admins. */
    moderatorRoleIds: ids,
    viewerRoleIds: ids,
  }).prefault({}),
});

export type GuildConfig = z.infer<typeof guildConfigSchema>;
export type GuildConfigSection = keyof GuildConfig;
export const guildConfigSections = Object.keys(guildConfigSchema.shape) as GuildConfigSection[];

export function defaultGuildConfig(): GuildConfig {
  return guildConfigSchema.parse({});
}

/** Parses stored config, falling back to defaults per-section if a section is corrupt. */
export function parseGuildConfig(raw: unknown): GuildConfig {
  const result = guildConfigSchema.safeParse(raw ?? {});
  if (result.success) return result.data;
  const defaults = defaultGuildConfig() as Record<string, unknown>;
  const input = (raw ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of guildConfigSections) {
    const section = guildConfigSchema.shape[key].safeParse(input[key]);
    out[key] = section.success ? section.data : defaults[key];
  }
  return out as GuildConfig;
}

/** Sensitivity presets for the anti-raid engine. */
export function securityThresholds(cfg: GuildConfig["security"]) {
  const scale = { low: 2, medium: 1, high: 0.6, paranoid: 0.35 }[cfg.sensitivity];
  return {
    joins: Math.max(3, Math.round(cfg.joinSpike.joins * scale)),
    perSeconds: cfg.joinSpike.perSeconds,
    suspicionScore: { low: 90, medium: 75, high: 60, paranoid: 45 }[cfg.sensitivity],
    minAccountAgeDays: cfg.minAccountAgeDays,
  };
}
