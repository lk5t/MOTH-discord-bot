/**
 * Server archetypes: hand-designed layouts for the kinds of Discord servers
 * people actually run. The Architect picks the closest one, then applies the
 * user's explicit requests on top. Each archetype decides its own sections,
 * staff roles, ticket types (with the right questions) and info posts.
 */

export interface ArchChannel { key: string; name: string; emoji: string; type?: "text" | "voice" | "forum" | "announcement"; topic?: string; readOnly?: boolean; slowmode?: number; staffOnly?: boolean; userLimit?: number }
export interface ArchSection { key: string; name: string; emoji: string; channels: ArchChannel[]; staffOnly?: boolean; visibleTo?: string[]; optional?: string }
export interface ArchRole { key: string; name: string; color: string; preset: "admin" | "manager" | "moderator" | "support" | "member" | "cosmetic"; hoist?: boolean; mentionable?: boolean }
export interface ArchTicket { label: string; emoji: string; description: string; staff?: string[]; questions?: { label: string; long?: boolean; required?: boolean; placeholder?: string }[]; priority?: "low" | "normal" | "high" | "urgent" }
export interface ArchPanel { key: string; name: string; channel: ArchChannel; title: string; description: string; tickets: ArchTicket[] }
export interface ArchPost { channel: string; title: string; body: string }

export interface Archetype {
  key: string;
  label: string;
  /** Words that point to this archetype (scored, best match wins). */
  match: RegExp[];
  color: string;
  tone: "professional" | "friendly" | "playful";
  memberRole: string;
  /** Staff roles between Admin and Member, highest first. */
  staff: ArchRole[];
  /** Community roles (ranks, customers, VIP…), highest first. */
  extraRoles: ArchRole[];
  pings: { key: string; label: string; emoji: string }[];
  /** Extra Start Here channels (welcome/rules/announcements/roles are added automatically). */
  info: ArchChannel[];
  sections: ArchSection[];
  panels: ArchPanel[];
  features: string[];
  rules: string[];
  faq: [string, string][];
  posts: ArchPost[];
}

const q = (label: string, long = false, required = true, placeholder?: string) => ({ label, long, required, placeholder });
const REPORT: ArchTicket = { label: "Report a member", emoji: "🚩", description: "Report rule-breaking privately", staff: ["moderator"], questions: [q("Who are you reporting? (name or ID)"), q("What happened?", true), q("Any proof? (links to screenshots)", true, false)], priority: "high" };
const APPEAL: ArchTicket = { label: "Appeal a punishment", emoji: "⚖️", description: "Warned, muted or banned unfairly?", staff: ["admin"], questions: [q("What punishment did you get?"), q("Why should it be removed?", true)] };
const PARTNER: ArchTicket = { label: "Partnership", emoji: "🤝", description: "Partner or collaborate with us", staff: ["admin"], questions: [q("Your server / brand and link"), q("Member count"), q("What do you have in mind?", true)] };
const GENERAL: ArchTicket = { label: "General support", emoji: "💬", description: "Questions or help with anything", questions: [q("How can we help?", true)] };
const STAFF_APP: ArchTicket = { label: "Staff application", emoji: "📝", description: "Apply to join the team", staff: ["admin"], questions: [q("Age and timezone"), q("Hours you can help per week"), q("Previous experience", true), q("Why you?", true)] };
const vc = (key: string, name: string, userLimit?: number): ArchChannel => ({ key, name, emoji: "🔊", type: "voice", userLimit });
const supportChannel = (name = "support"): ArchChannel => ({ key: "open_ticket", name, emoji: "🎫", readOnly: true, topic: "Need help? Open a private ticket below." });

const GAMING_BASE_STAFF: ArchRole[] = [
  { key: "moderator", name: "Moderator", color: "#F43F5E", preset: "moderator", hoist: true },
  { key: "support", name: "Helper", color: "#FB7185", preset: "support", hoist: true },
];

export const ARCHETYPES: Archetype[] = [
  {
    key: "shop", label: "Online shop / store", color: "#16A34A", tone: "professional", memberRole: "Member",
    match: [/\b(shop|store|sell(ing|er)?|buy(ing)?|purchases?|products?|orders?|accounts? for sale|services? for sale|marketplace|resell(er)?s?|digital goods|keys|boosting service|vouch(es)?|restocks?|checkout|payments?)\b/i],
    staff: [{ key: "moderator", name: "Moderator", color: "#22C55E", preset: "moderator", hoist: true }, { key: "support", name: "Support Agent", color: "#4ADE80", preset: "support", hoist: true }],
    extraRoles: [{ key: "reseller", name: "Reseller", color: "#A3E635", preset: "member", hoist: true }, { key: "customer", name: "Customer", color: "#86EFAC", preset: "member", hoist: true }],
    pings: [{ key: "ping_restock", label: "Restocks", emoji: "📦" }, { key: "ping_deals", label: "Deals & sales", emoji: "🏷️" }],
    info: [{ key: "how_to_buy", name: "how-to-buy", emoji: "🛒", readOnly: true, topic: "Step-by-step: how to order." }, { key: "payment_methods", name: "payment-methods", emoji: "💳", readOnly: true }, { key: "tos", name: "terms-of-service", emoji: "📄", readOnly: true }],
    sections: [
      { key: "store", name: "Store", emoji: "🛍️", channels: [{ key: "products", name: "products", emoji: "📦", readOnly: true, topic: "Everything we sell, with prices." }, { key: "restocks", name: "restocks", emoji: "🔔", type: "announcement", readOnly: true }, { key: "deals", name: "deals", emoji: "🏷️", readOnly: true }, { key: "order_status", name: "order-status", emoji: "🚚", readOnly: true, topic: "Delivery times and service status." }] },
      { key: "trust", name: "Reviews", emoji: "⭐", channels: [{ key: "vouches", name: "vouches", emoji: "✅", slowmode: 60, topic: "Bought something? Leave a review." }, { key: "proofs", name: "proofs", emoji: "📸", readOnly: true }] },
      { key: "community", name: "Community", emoji: "💬", channels: [{ key: "general", name: "general", emoji: "💬" }, { key: "questions", name: "pre-sale-questions", emoji: "❓" }] },
    ],
    panels: [{
      key: "support", name: "Support", channel: supportChannel("support"), title: "🛒 Customer support", description: "Pick what you need — a private channel opens with our team. Never pay anyone who DMs you.",
      tickets: [
        { label: "Purchase", emoji: "🛒", description: "Buy a product or ask about an order", questions: [q("What would you like to buy?"), q("Quantity / plan"), q("Payment method you'll use")] },
        { label: "Order not received", emoji: "📦", description: "Paid but didn't get your order", priority: "high", questions: [q("Order ID / transaction ID"), q("What did you order and when?"), q("Proof of payment (link)", false, false)] },
        { label: "Payment problem", emoji: "💳", description: "Failed, double or pending payment", priority: "high", staff: ["admin"], questions: [q("Payment method"), q("Transaction ID"), q("What went wrong?", true)] },
        { label: "Refund / replacement", emoji: "↩️", description: "Request a refund or replacement", staff: ["admin"], questions: [q("Order ID"), q("Reason for the request", true)] },
        { label: "Product question", emoji: "❓", description: "Ask before you buy", questions: [q("Which product?"), q("Your question", true)] },
        { label: "Reseller / partnership", emoji: "🤝", description: "Become a reseller or partner", staff: ["admin"], questions: [q("Your store / audience"), q("Expected volume"), q("Anything else?", true, false)] },
      ],
    }],
    features: ["verification", "announcements", "faq", "suggestions"],
    rules: ["**Only buy through tickets.** Staff will never DM you first or ask you to pay outside a ticket.", "**No chargebacks.** Contact support first — chargebacks result in a permanent ban.", "**Be honest in vouches.** Fake reviews are removed."],
    faq: [["How do I buy?", "Open a **Purchase** ticket in #support, choose your product and pay using the method staff give you."], ["How long is delivery?", "Most orders are delivered within minutes; check #order-status for current times."], ["Can I get a refund?", "See #terms-of-service and open a **Refund** ticket with your order ID."]],
    posts: [{ channel: "how_to_buy", title: "🛒 How to buy", body: "**1.** Browse #products\n**2.** Open a **Purchase** ticket in #support\n**3.** Pay using the method staff provide\n**4.** Receive your order in the ticket\n**5.** Leave a review in #vouches 💚" }],
  },
  {
    key: "minecraft", label: "Minecraft server network", color: "#22C55E", tone: "friendly", memberRole: "Player",
    match: [/\bminecraft|smp|survival server|skyblock|prison server|bedwars|factions|lifesteal|mc server|server ip|paper|spigot|bungee\b/i],
    staff: [{ key: "srmod", name: "Sr. Moderator", color: "#E11D48", preset: "moderator", hoist: true }, { key: "moderator", name: "Moderator", color: "#F43F5E", preset: "moderator", hoist: true }, { key: "support", name: "Helper", color: "#FB7185", preset: "support", hoist: true }, { key: "builder", name: "Builder", color: "#F59E0B", preset: "member", hoist: true }, { key: "developer", name: "Developer", color: "#38BDF8", preset: "member", hoist: true }],
    extraRoles: [{ key: "media", name: "Media", color: "#A855F7", preset: "member", hoist: true }, { key: "rank_mvp", name: "MVP", color: "#22D3EE", preset: "cosmetic", hoist: true }, { key: "rank_vip", name: "VIP", color: "#4ADE80", preset: "cosmetic", hoist: true }],
    pings: [{ key: "ping_updates", label: "Server updates", emoji: "🛠️" }, { key: "ping_events", label: "Events", emoji: "🎉" }, { key: "ping_sales", label: "Store sales", emoji: "🏷️" }],
    info: [{ key: "server_info", name: "server-info", emoji: "🧱", readOnly: true, topic: "IP, version and how to join." }, { key: "status", name: "server-status", emoji: "🟢", readOnly: true }, { key: "store", name: "store", emoji: "🛒", readOnly: true, topic: "Ranks and perks — buy at the webstore." }],
    sections: [
      { key: "news", name: "News", emoji: "📰", channels: [{ key: "changelog", name: "changelog", emoji: "🛠️", type: "announcement", readOnly: true }, { key: "events", name: "events", emoji: "🎉", readOnly: true }, { key: "sneak_peeks", name: "sneak-peeks", emoji: "👀", readOnly: true }] },
      { key: "community", name: "Community", emoji: "💬", channels: [{ key: "general", name: "general", emoji: "💬" }, { key: "builds", name: "builds", emoji: "🏰", slowmode: 10, topic: "Show off your builds." }, { key: "media", name: "clips-and-media", emoji: "📸", slowmode: 10 }, { key: "trading", name: "trading", emoji: "💱", slowmode: 30 }, { key: "suggestions", name: "suggestions", emoji: "💡", type: "forum" }, { key: "bug_reports", name: "bug-reports", emoji: "🐛", type: "forum" }] },
      { key: "voice", name: "Voice", emoji: "🔊", channels: [vc("vc_general", "General"), vc("vc_party1", "Party 1", 4), vc("vc_party2", "Party 2", 4), vc("vc_afk", "AFK")] },
    ],
    panels: [{
      key: "support", name: "Support", channel: supportChannel(), title: "🎫 Server support", description: "Choose a category — staff will help you in a private channel.",
      tickets: [
        { ...GENERAL, label: "In-game help" , questions: [q("Your Minecraft username"), q("How can we help?", true)] },
        { label: "Store / purchase", emoji: "🛒", description: "Rank or item didn't arrive", staff: ["admin"], priority: "high", questions: [q("Minecraft username"), q("What did you buy?"), q("Transaction ID (from the receipt)")] },
        { label: "Player report", emoji: "🚩", description: "Hacking, griefing, scamming", staff: ["moderator"], priority: "high", questions: [q("Who are you reporting? (IGN)"), q("What did they do and where?", true), q("Video / screenshot proof", true, false)] },
        { label: "Bug report", emoji: "🐛", description: "Something's broken", staff: ["developer"], questions: [q("What's the bug?", true), q("How can we reproduce it?", true)] },
        { label: "Ban appeal", emoji: "⚖️", description: "Appeal an in-game or Discord ban", staff: ["admin"], questions: [q("Minecraft username"), q("Reason you were banned"), q("Why should we unban you?", true)] },
      ],
    }, {
      key: "apps", name: "Applications", channel: { key: "applications", name: "applications", emoji: "📝", readOnly: true, topic: "Apply for staff, builder or media rank." }, title: "📝 Applications", description: "Want to help run the server? Apply below.",
      tickets: [STAFF_APP, { label: "Builder application", emoji: "🏰", description: "Join the build team", staff: ["admin"], questions: [q("IGN and age"), q("Portfolio / screenshots of your builds", true)] }, { label: "Media rank", emoji: "🎥", description: "YouTubers & streamers", staff: ["admin"], questions: [q("Channel link"), q("Subscribers / average viewers"), q("Have you made content on our server?", true)] }],
    }],
    features: ["announcements", "faq", "leveling", "giveaways", "suggestions", "verification"],
    rules: ["**No hacked clients, x-ray or exploits.** Report bugs instead of abusing them.", "**No griefing or scamming** other players.", "**No real-money trading** outside the official store."],
    faq: [["What's the IP?", "See #server-info for the IP and supported versions."], ["My purchase didn't arrive", "Open a **Store / purchase** ticket with your username and transaction ID."], ["How do I report a hacker?", "Open a **Player report** ticket with video proof."]],
    posts: [{ channel: "server_info", title: "🧱 How to join", body: "**IP:** `play.yourserver.net`\n**Version:** 1.20 – 1.21 (Java & Bedrock)\n**Store:** store.yourserver.net\n\nEdit this message with your real details." }],
  },
  {
    key: "fivem", label: "FiveM / GTA roleplay city", color: "#3B82F6", tone: "professional", memberRole: "Citizen",
    match: [/\bfive ?m|gta ?(rp|roleplay)|rp city|whitelist(ed)?|redm|ragemp|qbcore|esx|los santos\b/i],
    staff: [{ key: "headadmin", name: "Head Admin", color: "#DC2626", preset: "manager", hoist: true }, { key: "moderator", name: "Staff", color: "#F43F5E", preset: "moderator", hoist: true }, { key: "support", name: "Support", color: "#FB7185", preset: "support", hoist: true }, { key: "developer", name: "Developer", color: "#38BDF8", preset: "member", hoist: true }],
    extraRoles: [{ key: "police", name: "Police (LSPD)", color: "#2563EB", preset: "member", hoist: true }, { key: "ems", name: "EMS", color: "#EF4444", preset: "member", hoist: true }, { key: "mechanic", name: "Mechanic", color: "#F59E0B", preset: "member", hoist: true }, { key: "whitelisted", name: "Whitelisted", color: "#22C55E", preset: "member" }],
    pings: [{ key: "ping_restart", label: "Server restarts", emoji: "🔄" }, { key: "ping_updates", label: "City updates", emoji: "🛠️" }],
    info: [{ key: "city_rules", name: "city-rules", emoji: "📜", readOnly: true, topic: "Roleplay rules — read before applying." }, { key: "connect", name: "how-to-connect", emoji: "🔌", readOnly: true }, { key: "status", name: "server-status", emoji: "🟢", readOnly: true }, { key: "donations", name: "donations", emoji: "💎", readOnly: true, topic: "Support the city — perks list." }],
    sections: [
      { key: "city", name: "City", emoji: "🌆", channels: [{ key: "changelog", name: "changelog", emoji: "🛠️", type: "announcement", readOnly: true }, { key: "general", name: "general-ooc", emoji: "💬", topic: "Out-of-character chat." }, { key: "clips", name: "clips", emoji: "🎬", slowmode: 30 }, { key: "marketplace", name: "marketplace", emoji: "🛒", type: "forum" }, { key: "suggestions", name: "suggestions", emoji: "💡", type: "forum" }] },
      { key: "departments", name: "Departments", emoji: "🏛️", channels: [{ key: "lspd", name: "lspd", emoji: "👮", staffOnly: true }, { key: "ems_ch", name: "ems", emoji: "🚑", staffOnly: true }, { key: "mechanics", name: "mechanics", emoji: "🔧", staffOnly: true }] },
      { key: "voice", name: "Voice", emoji: "🔊", channels: [vc("vc_waiting", "Whitelist Waiting Room"), vc("vc_general", "General"), vc("vc_support", "Support Waiting")] },
    ],
    panels: [{
      key: "support", name: "Support", channel: supportChannel("support"), title: "🎫 City support", description: "Pick a category to talk to staff privately.",
      tickets: [
        { ...GENERAL, questions: [q("Character name"), q("How can we help?", true)] },
        { label: "Player report", emoji: "🚩", description: "RDM, VDM, FailRP, metagaming", staff: ["moderator"], priority: "high", questions: [q("Who? (character name / ID)"), q("Rule broken and what happened", true), q("Clip (required for reports)", true)] },
        { label: "Donation / perks", emoji: "💎", description: "Donation didn't apply", staff: ["headadmin"], questions: [q("What did you buy?"), q("Transaction ID")] },
        { label: "Refund request", emoji: "↩️", description: "Lost items or money to a bug", staff: ["moderator"], questions: [q("What did you lose?"), q("How did it happen?", true), q("Clip / proof", true)] },
        { label: "Bug report", emoji: "🐛", description: "Scripts or cars broken", staff: ["developer"], questions: [q("What's broken?", true)] },
        { ...APPEAL, label: "Ban appeal" },
      ],
    }, {
      key: "apps", name: "Applications", channel: { key: "applications", name: "applications", emoji: "📝", readOnly: true, topic: "Whitelist and job applications." }, title: "📝 Applications", description: "Join the city or a department.",
      tickets: [
        { label: "Whitelist application", emoji: "🪪", description: "Apply to play in the city", staff: ["support"], questions: [q("Age and timezone"), q("RP experience", true), q("Character name & backstory", true), q("What is RDM, VDM and metagaming?", true)] },
        { label: "Police (LSPD)", emoji: "👮", description: "Join the police department", staff: ["headadmin"], questions: [q("Character name"), q("Why do you want to join?", true)] },
        { label: "EMS", emoji: "🚑", description: "Join EMS", staff: ["headadmin"], questions: [q("Character name"), q("Why EMS?", true)] },
        STAFF_APP,
      ],
    }],
    features: ["verification", "announcements", "faq"],
    rules: ["**No RDM / VDM.** Every kill needs a roleplay reason.", "**No metagaming or powergaming.**", "**Stay in character** in the city; use #general-ooc for OOC chat.", "**Clips are required** for every report."],
    faq: [["How do I get whitelisted?", "Open a **Whitelist application** in #applications."], ["How do I connect?", "See #how-to-connect."], ["I lost items to a bug", "Open a **Refund request** ticket with a clip."]],
    posts: [{ channel: "connect", title: "🔌 How to connect", body: "Open FiveM → **F8** → `connect your.server.ip`\nOr search **YOUR CITY** in the server list.\n\nYou must be **whitelisted** first — apply in #applications." }],
  },
  {
    key: "saas", label: "Software / SaaS product community", color: "#6366F1", tone: "professional", memberRole: "User",
    match: [/\b(saas|software|web ?app|mobile app|platform|api|plugin|extension|startup|our product|beta testers?|changelog|subscription plans?)\b/i],
    staff: [{ key: "moderator", name: "Community Team", color: "#818CF8", preset: "moderator", hoist: true }, { key: "support", name: "Support", color: "#A5B4FC", preset: "support", hoist: true }, { key: "developer", name: "Engineering", color: "#38BDF8", preset: "member", hoist: true }],
    extraRoles: [{ key: "customer", name: "Customer", color: "#C7D2FE", preset: "member", hoist: true }, { key: "beta", name: "Beta Tester", color: "#FDE68A", preset: "member" }],
    pings: [{ key: "ping_releases", label: "Releases", emoji: "🚀" }, { key: "ping_status", label: "Status & incidents", emoji: "🟠" }],
    info: [{ key: "status", name: "status", emoji: "🟢", readOnly: true, topic: "Incidents and maintenance." }, { key: "docs", name: "docs-and-links", emoji: "📚", readOnly: true }],
    sections: [
      { key: "product", name: "Product", emoji: "🚀", channels: [{ key: "changelog", name: "changelog", emoji: "🚀", type: "announcement", readOnly: true }, { key: "roadmap", name: "roadmap", emoji: "🗺️", readOnly: true }, { key: "feature_requests", name: "feature-requests", emoji: "💡", type: "forum" }, { key: "showcase", name: "showcase", emoji: "✨" }] },
      { key: "help", name: "Help", emoji: "🛟", channels: [{ key: "help_forum", name: "help", emoji: "🛟", type: "forum", topic: "Ask the community — staff check in too." }, { key: "general", name: "general", emoji: "💬" }] },
      { key: "beta", name: "Beta", emoji: "🧪", visibleTo: ["beta"], channels: [{ key: "beta_chat", name: "beta-chat", emoji: "🧪" }, { key: "beta_feedback", name: "beta-feedback", emoji: "📝", type: "forum" }] },
    ],
    panels: [{
      key: "support", name: "Support", channel: supportChannel("contact-support"), title: "🛟 Contact support", description: "For account or billing questions, open a private ticket. For how-to questions try #help first.",
      tickets: [
        { label: "Technical support", emoji: "🛠️", description: "Something isn't working", questions: [q("Account email / ID"), q("What's happening? Include error messages", true), q("Steps to reproduce", true, false)] },
        { label: "Billing", emoji: "💳", description: "Invoices, charges, plan changes", staff: ["admin"], questions: [q("Account email"), q("What do you need?", true)] },
        { label: "Account access", emoji: "🔐", description: "Locked out, 2FA, ownership", priority: "high", questions: [q("Account email / username"), q("What happened?", true)] },
        { label: "Bug report", emoji: "🐛", description: "Report a bug", staff: ["developer"], questions: [q("What's the bug?", true), q("Steps to reproduce", true), q("Version / platform")] },
        { label: "Sales & enterprise", emoji: "🏢", description: "Plans for teams", staff: ["admin"], questions: [q("Company and team size"), q("What do you need?", true)] },
        { label: "Security report", emoji: "🛡️", description: "Responsible disclosure", staff: ["admin"], priority: "urgent", questions: [q("Describe the issue (no public details)", true)] },
      ],
    }],
    features: ["announcements", "faq", "suggestions", "verification"],
    rules: ["**Never share account passwords or API keys**, even with staff.", "**Use #help for how-to questions** and tickets for account issues.", "**No spam or unsolicited promotion.**"],
    faq: [["Where are the docs?", "See #docs-and-links."], ["I found a bug", "Open a **Bug report** ticket or post in #help."], ["How do I change my plan?", "Open a **Billing** ticket."]],
    posts: [],
  },
  {
    key: "esports", label: "Esports organisation", color: "#E11D48", tone: "professional", memberRole: "Fan",
    match: [/\besports?|competitive team|org(anisation|anization)?|roster|scrims?|tryouts?|tournaments?|league team|pro team\b/i],
    staff: [{ key: "manager", name: "Team Manager", color: "#BE123C", preset: "manager", hoist: true }, { key: "coach", name: "Coach", color: "#F43F5E", preset: "moderator", hoist: true }, { key: "moderator", name: "Moderator", color: "#FB7185", preset: "moderator", hoist: true }],
    extraRoles: [{ key: "player", name: "Player", color: "#FDA4AF", preset: "member", hoist: true }, { key: "sub", name: "Substitute", color: "#FECDD3", preset: "member", hoist: true }, { key: "content", name: "Content Creator", color: "#A855F7", preset: "member", hoist: true }],
    pings: [{ key: "ping_matches", label: "Match day", emoji: "⚔️" }, { key: "ping_giveaways", label: "Giveaways", emoji: "🎁" }],
    info: [{ key: "schedule", name: "match-schedule", emoji: "📅", readOnly: true }, { key: "results", name: "results", emoji: "🏆", readOnly: true }],
    sections: [
      { key: "fans", name: "Fan Zone", emoji: "📣", channels: [{ key: "general", name: "general", emoji: "💬" }, { key: "match_chat", name: "match-day", emoji: "⚔️", slowmode: 5 }, { key: "clips", name: "clips", emoji: "🎬", slowmode: 15 }, { key: "merch", name: "merch", emoji: "👕", readOnly: true }] },
      { key: "team", name: "Team", emoji: "🏆", visibleTo: ["player", "sub", "coach", "manager"], channels: [{ key: "team_chat", name: "team-chat", emoji: "🏆" }, { key: "scrims", name: "scrims", emoji: "⚔️" }, { key: "vods", name: "vod-review", emoji: "🎞️" }, { key: "strategy", name: "strategy", emoji: "🧠" }, vc("team_comms", "Team Comms", 6)] },
      { key: "voice", name: "Voice", emoji: "🔊", channels: [vc("vc_watch", "Watch Party"), vc("vc_general", "General")] },
    ],
    panels: [{
      key: "support", name: "Contact", channel: supportChannel("contact-us"), title: "📨 Contact the org", description: "Choose a reason below.",
      tickets: [
        { label: "Tryouts", emoji: "🎯", description: "Apply to play for us", staff: ["manager", "coach"], questions: [q("In-game name, rank and role"), q("Tracker / stats link"), q("Competitive experience", true)] },
        { label: "Sponsorship / business", emoji: "💼", description: "Sponsors and brand deals", staff: ["admin"], questions: [q("Company"), q("Proposal", true)] },
        { label: "Content creator", emoji: "🎥", description: "Join as a creator", staff: ["manager"], questions: [q("Channel link"), q("Average views")] },
        GENERAL, REPORT,
      ],
    }],
    features: ["announcements", "giveaways", "verification", "faq"],
    rules: ["**No toxicity towards players** — win or lose.", "**No leaking scrim results or strategies.**"],
    faq: [["How do I try out?", "Open a **Tryouts** ticket in #contact-us."], ["When's the next match?", "Check #match-schedule."]],
    posts: [],
  },
  {
    key: "creator", label: "Creator / streamer community", color: "#A855F7", tone: "playful", memberRole: "Viewer",
    match: [/\b(stream(er|ing)?|youtube(r)?|twitch|kick\.com|tiktok(er)?|content creator|vtuber|podcast|my (fans|viewers|subs|community)|patreon|subscribers?)\b/i],
    staff: [{ key: "moderator", name: "Moderator", color: "#C084FC", preset: "moderator", hoist: true }, { key: "editor", name: "Editor", color: "#38BDF8", preset: "member", hoist: true }],
    extraRoles: [{ key: "vip", name: "VIP", color: "#F0ABFC", preset: "member", hoist: true }, { key: "subscriber", name: "Subscriber", color: "#E9D5FF", preset: "member", hoist: true }],
    pings: [{ key: "ping_live", label: "Live alerts", emoji: "🔴" }, { key: "ping_uploads", label: "New videos", emoji: "🎬" }, { key: "ping_giveaways", label: "Giveaways", emoji: "🎁" }],
    info: [{ key: "socials", name: "socials", emoji: "🔗", readOnly: true }],
    sections: [
      { key: "content", name: "Content", emoji: "🎬", channels: [{ key: "live", name: "live-now", emoji: "🔴", readOnly: true, topic: "Stream and upload alerts." }, { key: "uploads", name: "new-videos", emoji: "🎬", readOnly: true }, { key: "clips", name: "clips", emoji: "✂️", slowmode: 15 }, { key: "fan_art", name: "fan-art", emoji: "🎨", slowmode: 15 }] },
      { key: "community", name: "Community", emoji: "💬", channels: [{ key: "general", name: "general", emoji: "💬" }, { key: "memes", name: "memes", emoji: "😂", slowmode: 5 }, { key: "suggestions", name: "video-ideas", emoji: "💡", type: "forum" }] },
      { key: "vip", name: "Supporters", emoji: "💎", visibleTo: ["vip", "subscriber"], channels: [{ key: "vip_chat", name: "supporter-lounge", emoji: "💎" }, { key: "sneak_peeks", name: "sneak-peeks", emoji: "👀", readOnly: true }] },
      { key: "voice", name: "Voice", emoji: "🔊", channels: [vc("vc_watch", "Watch Party"), vc("vc_hangout", "Hangout")] },
    ],
    panels: [{
      key: "support", name: "Contact", channel: supportChannel("contact"), title: "📨 Contact", description: "Choose why you're reaching out.",
      tickets: [
        { label: "Business / collab", emoji: "💼", description: "Sponsorships and collaborations", staff: ["admin"], questions: [q("Who are you / your brand"), q("What's the idea?", true)] },
        { label: "Supporter perks", emoji: "💎", description: "Sub or Patreon role missing", questions: [q("Platform and username"), q("What's missing?")] },
        GENERAL, REPORT,
      ],
    }],
    features: ["announcements", "giveaways", "leveling", "verification"],
    rules: ["**No self-promotion** without permission.", "**Don't spam the streamer** with pings or DMs."],
    faq: [["When are streams?", "Grab the **Live alerts** role in #roles and you'll be pinged."]],
    posts: [],
  },
  {
    key: "gaming", label: "Gaming community", color: "#DC143C", tone: "playful", memberRole: "Member",
    match: [/\b(gam(e|ing|er)s?|valorant|fortnite|apex|cs2|csgo|counter[- ]strike|overwatch|rust|ark|warzone|cod|call of duty|destiny|league of legends|dota|rocket league|genshin|palworld|elden ring|helldivers|marvel rivals|deadlock|lfg|squad)\b/i],
    staff: GAMING_BASE_STAFF, extraRoles: [{ key: "booster_vip", name: "VIP", color: "#F472B6", preset: "cosmetic", hoist: true }],
    pings: [{ key: "ping_events", label: "Game nights", emoji: "🎮" }, { key: "ping_giveaways", label: "Giveaways", emoji: "🎁" }],
    info: [],
    sections: [
      { key: "community", name: "Community", emoji: "💬", channels: [{ key: "general", name: "general", emoji: "💬" }, { key: "clips", name: "clips", emoji: "🎬", slowmode: 10 }, { key: "memes", name: "memes", emoji: "😂", slowmode: 5 }, { key: "events", name: "events", emoji: "🎉", readOnly: true }] },
      { key: "games", name: "Games", emoji: "🎮", channels: [{ key: "lfg", name: "looking-for-group", emoji: "🔎", slowmode: 30 }, { key: "game_chat", name: "game-chat", emoji: "🎮" }] },
      { key: "voice", name: "Voice", emoji: "🔊", channels: [vc("vc_lounge", "Lounge"), vc("vc_squad1", "Squad 1", 5), vc("vc_squad2", "Squad 2", 5), vc("vc_afk", "AFK")] },
    ],
    panels: [{ key: "support", name: "Support", channel: supportChannel(), title: "🎫 Need help?", description: "Open a private ticket with staff.", tickets: [GENERAL, REPORT, APPEAL, PARTNER] }],
    features: ["announcements", "leveling", "giveaways", "verification", "faq"],
    rules: ["**No cheating, exploits or account selling.**"],
    faq: [["How do I find teammates?", "Post in #looking-for-group or hop in a Squad voice channel."]],
    posts: [],
  },
  {
    key: "roleplay", label: "Roleplay / writing community", color: "#9F1239", tone: "friendly", memberRole: "Adventurer",
    match: [/\b(role ?play|rp server|lore|characters?|dnd|d&d|dungeons|tabletop|ttrpg|campaign|worldbuilding|fantasy realm)\b/i],
    staff: [{ key: "moderator", name: "Game Master", color: "#BE123C", preset: "moderator", hoist: true }, { key: "support", name: "Lore Keeper", color: "#FB7185", preset: "support", hoist: true }],
    extraRoles: [{ key: "approved", name: "Approved Character", color: "#FCA5A5", preset: "member" }],
    pings: [{ key: "ping_sessions", label: "Sessions", emoji: "🎲" }],
    info: [{ key: "lore", name: "lore", emoji: "📖", readOnly: true }, { key: "char_template", name: "character-template", emoji: "📋", readOnly: true }],
    sections: [
      { key: "characters", name: "Characters", emoji: "🧝", channels: [{ key: "characters", name: "character-sheets", emoji: "🧝", type: "forum" }, { key: "char_approval", name: "awaiting-approval", emoji: "⏳", staffOnly: true }] },
      { key: "rp", name: "The Realm", emoji: "🌍", channels: [{ key: "rp_main", name: "main-story", emoji: "🌍", slowmode: 5 }, { key: "tavern", name: "the-tavern", emoji: "🍺" }, { key: "quests", name: "quest-board", emoji: "📜", readOnly: true }] },
      { key: "ooc", name: "Out of character", emoji: "💭", channels: [{ key: "general", name: "ooc-chat", emoji: "💭" }, { key: "art", name: "art", emoji: "🎨" }, vc("vc_session", "Session Voice")] },
    ],
    panels: [{ key: "support", name: "Help", channel: supportChannel("ask-the-gms"), title: "🎲 Ask the GMs", description: "Private help from the game masters.", tickets: [{ label: "Character approval", emoji: "🧝", description: "Submit a character", questions: [q("Character name"), q("Link to your character sheet")] }, GENERAL, REPORT, APPEAL] }],
    features: ["announcements", "faq", "verification", "leveling"],
    rules: ["**Keep IC and OOC separate.**", "**No godmodding or powergaming.**", "**Respect content boundaries** — ask before dark themes."],
    faq: [["How do I start?", "Read #lore, fill in #character-template and submit it for approval."]],
    posts: [],
  },
  {
    key: "education", label: "Study / school community", color: "#0EA5E9", tone: "friendly", memberRole: "Student",
    match: [/\b(study|students?|school|university|college|class(es)?|course|homework|exam|tutor(ing)?|revision|learning|education)\b/i],
    staff: [{ key: "moderator", name: "Moderator", color: "#0284C7", preset: "moderator", hoist: true }, { key: "support", name: "Tutor", color: "#38BDF8", preset: "support", hoist: true }],
    extraRoles: [], pings: [{ key: "ping_sessions", label: "Study sessions", emoji: "📚" }],
    info: [{ key: "resources", name: "resources", emoji: "🔗", readOnly: true }],
    sections: [
      { key: "study", name: "Study", emoji: "📚", channels: [{ key: "homework_help", name: "homework-help", emoji: "❓", type: "forum" }, { key: "notes", name: "notes-sharing", emoji: "📝" }, { key: "accountability", name: "daily-goals", emoji: "🎯" }] },
      { key: "community", name: "Community", emoji: "💬", channels: [{ key: "general", name: "general", emoji: "💬" }, { key: "off_topic", name: "off-topic", emoji: "🌈" }] },
      { key: "voice", name: "Study rooms", emoji: "🔊", channels: [vc("vc_silent", "Silent Study"), vc("vc_focus", "Focus Room", 4), vc("vc_lounge", "Break Room")] },
    ],
    panels: [{ key: "support", name: "Help", channel: supportChannel("ask-a-tutor"), title: "📚 Ask a tutor", description: "Get private help.", tickets: [{ label: "Tutoring request", emoji: "📚", description: "One-to-one help", staff: ["support"], questions: [q("Subject and level"), q("What are you stuck on?", true)] }, GENERAL, REPORT] }],
    features: ["leveling", "faq", "announcements"],
    rules: ["**No cheating on live exams.** Helping you understand is fine.", "**Keep study rooms quiet.**"],
    faq: [["How do I get help?", "Post in #homework-help or open a **Tutoring request**."]],
    posts: [],
  },
  {
    key: "developer", label: "Developer / open-source community", color: "#F97316", tone: "friendly", memberRole: "Developer",
    match: [/\b(developers?|programming|coding|code|open[- ]source|github|software engineers?|hackathon|devs?|library|framework|sdk)\b/i],
    staff: [{ key: "maintainer", name: "Maintainer", color: "#EA580C", preset: "moderator", hoist: true }, { key: "moderator", name: "Moderator", color: "#FB923C", preset: "moderator", hoist: true }, { key: "contributor", name: "Contributor", color: "#FDBA74", preset: "member", hoist: true }],
    extraRoles: [], pings: [{ key: "ping_releases", label: "Releases", emoji: "🏷️" }],
    info: [{ key: "links", name: "links-and-docs", emoji: "🔗", readOnly: true }],
    sections: [
      { key: "help", name: "Help", emoji: "🛠️", channels: [{ key: "help_forum", name: "help", emoji: "🛠️", type: "forum" }, { key: "general", name: "general", emoji: "💬" }] },
      { key: "project", name: "Project", emoji: "🚀", channels: [{ key: "releases", name: "releases", emoji: "🏷️", type: "announcement", readOnly: true }, { key: "contributing", name: "contributing", emoji: "🤝" }, { key: "showcase", name: "show-and-tell", emoji: "✨" }, { key: "github_feed", name: "github-feed", emoji: "🐙", readOnly: true }] },
      { key: "voice", name: "Voice", emoji: "🔊", channels: [vc("vc_pair", "Pair Programming"), vc("vc_lounge", "Lounge")] },
    ],
    panels: [{ key: "support", name: "Contact", channel: supportChannel("contact-maintainers"), title: "📨 Contact maintainers", description: "Private reports only — ask questions in #help.", tickets: [{ label: "Security vulnerability", emoji: "🛡️", description: "Responsible disclosure", staff: ["maintainer"], priority: "urgent", questions: [q("Describe the issue privately", true)] }, PARTNER, REPORT] }],
    features: ["announcements", "faq", "suggestions"],
    rules: ["**Use the #help forum** — one post per question, with code and errors.", "**No DMing maintainers for support.**"],
    faq: [["Where do I report bugs?", "Open a GitHub issue; security issues go in a private ticket."]],
    posts: [],
  },
  {
    key: "art", label: "Artist / commissions", color: "#EC4899", tone: "friendly", memberRole: "Member",
    match: [/\b(art(ist)?s?|commissions?|drawing|illustrat(ion|or)|design(er)?s?|portfolio|graphic|pfp|emotes?|overlays?|animation)\b/i],
    staff: [{ key: "moderator", name: "Moderator", color: "#F472B6", preset: "moderator", hoist: true }],
    extraRoles: [{ key: "client", name: "Client", color: "#FBCFE8", preset: "member", hoist: true }], pings: [{ key: "ping_slots", label: "Commission slots", emoji: "🎨" }],
    info: [{ key: "prices", name: "prices", emoji: "💰", readOnly: true }, { key: "tos", name: "commission-terms", emoji: "📄", readOnly: true }, { key: "status", name: "commission-status", emoji: "🟢", readOnly: true }],
    sections: [
      { key: "gallery", name: "Gallery", emoji: "🖼️", channels: [{ key: "portfolio", name: "portfolio", emoji: "🖼️", readOnly: true }, { key: "wip", name: "work-in-progress", emoji: "✏️", readOnly: true }, { key: "reviews", name: "reviews", emoji: "⭐", slowmode: 60 }] },
      { key: "community", name: "Community", emoji: "💬", channels: [{ key: "general", name: "general", emoji: "💬" }, { key: "share_art", name: "share-your-art", emoji: "🎨", slowmode: 30 }] },
    ],
    panels: [{ key: "support", name: "Commissions", channel: supportChannel("order-here"), title: "🎨 Commissions", description: "Request art or ask about an order.", tickets: [
      { label: "New commission", emoji: "🎨", description: "Request a piece", questions: [q("Type (icon, emotes, full art…)"), q("Describe what you want + references", true), q("Deadline and budget")] },
      { label: "Order update", emoji: "📦", description: "Check on your commission", questions: [q("Order name / number")] },
      { label: "Payment / refund", emoji: "💳", description: "Payment questions", staff: ["admin"], questions: [q("Order and payment ID"), q("What do you need?", true)] }, GENERAL] }],
    features: ["announcements", "faq"],
    rules: ["**Don't repost or trace art** without credit.", "**Payment is upfront** unless agreed otherwise — see #commission-terms."],
    faq: [["Are commissions open?", "Check #commission-status and grab the **Commission slots** role."]],
    posts: [],
  },
  {
    key: "agency", label: "Agency / freelance services", color: "#0F766E", tone: "professional", memberRole: "Client",
    match: [/\b(agency|freelanc(e|er|ing)|services|clients?|marketing|seo|web ?design|video editing|consulting|quotes?)\b/i],
    staff: [{ key: "manager", name: "Account Manager", color: "#14B8A6", preset: "moderator", hoist: true }, { key: "support", name: "Team", color: "#5EEAD4", preset: "support", hoist: true }],
    extraRoles: [{ key: "client_vip", name: "Retainer Client", color: "#99F6E4", preset: "member", hoist: true }], pings: [{ key: "ping_offers", label: "Offers", emoji: "🏷️" }],
    info: [{ key: "services", name: "services", emoji: "🧰", readOnly: true }, { key: "pricing", name: "pricing", emoji: "💰", readOnly: true }, { key: "portfolio", name: "portfolio", emoji: "🖼️", readOnly: true }],
    sections: [{ key: "trust", name: "Results", emoji: "⭐", channels: [{ key: "testimonials", name: "testimonials", emoji: "⭐", slowmode: 60 }, { key: "case_studies", name: "case-studies", emoji: "📈", readOnly: true }] }, { key: "community", name: "Community", emoji: "💬", channels: [{ key: "general", name: "general", emoji: "💬" }] }],
    panels: [{ key: "support", name: "Orders", channel: supportChannel("get-a-quote"), title: "📨 Work with us", description: "Get a quote or support for an existing order.", tickets: [
      { label: "Get a quote", emoji: "🧾", description: "Start a new project", questions: [q("Service you need"), q("Project details", true), q("Budget and deadline")] },
      { label: "Order support", emoji: "📦", description: "Existing project help", questions: [q("Order / project name"), q("What do you need?", true)] },
      { label: "Billing", emoji: "💳", description: "Invoices and payments", staff: ["admin"], questions: [q("Invoice number"), q("Question", true)] }, PARTNER] }],
    features: ["announcements", "faq", "verification"],
    rules: ["**All orders go through tickets.** We never take payment in DMs."],
    faq: [["How do I order?", "Open a **Get a quote** ticket."]],
    posts: [],
  },
  {
    key: "crypto", label: "Crypto / Web3 project", color: "#F59E0B", tone: "professional", memberRole: "Community",
    match: [/\b(crypto|web3|nft|token|defi|blockchain|dao|airdrop|wallet|holders?|mint)\b/i],
    staff: [{ key: "moderator", name: "Moderator", color: "#FBBF24", preset: "moderator", hoist: true }, { key: "support", name: "Support", color: "#FCD34D", preset: "support", hoist: true }],
    extraRoles: [{ key: "holder", name: "Holder", color: "#FDE68A", preset: "member", hoist: true }], pings: [{ key: "ping_ann", label: "Announcements", emoji: "📢" }],
    info: [{ key: "official_links", name: "official-links", emoji: "🔗", readOnly: true, topic: "The ONLY official links. Everything else is a scam." }, { key: "roadmap", name: "roadmap", emoji: "🗺️", readOnly: true }, { key: "scam_warning", name: "scam-warning", emoji: "⚠️", readOnly: true }],
    sections: [{ key: "community", name: "Community", emoji: "💬", channels: [{ key: "general", name: "general", emoji: "💬", slowmode: 5 }, { key: "ideas", name: "ideas", emoji: "💡", type: "forum" }] }, { key: "holders", name: "Holders", emoji: "💎", visibleTo: ["holder"], channels: [{ key: "holder_chat", name: "holder-chat", emoji: "💎" }, { key: "alpha", name: "alpha", emoji: "🔐", readOnly: true }] }],
    panels: [{ key: "support", name: "Support", channel: supportChannel("support"), title: "🛟 Official support", description: "Support happens ONLY here. Admins will never DM you first or ask for your seed phrase.", tickets: [
      { label: "Technical support", emoji: "🛠️", description: "Wallet, mint or site problems", questions: [q("Wallet address (public only!)"), q("What's wrong?", true)] },
      { label: "Report a scam", emoji: "🚨", description: "Fake links or impersonators", staff: ["moderator"], priority: "urgent", questions: [q("Link or user"), q("What happened?", true)] }, PARTNER] }],
    features: ["verification", "announcements", "faq"],
    rules: ["**Never share your seed phrase or private key.** Staff will NEVER ask.", "**Only trust links in #official-links.**", "**No shilling other projects.**"],
    faq: [["Is this link official?", "Only links in #official-links are official."]],
    posts: [{ channel: "scam_warning", title: "⚠️ Stay safe", body: "• Staff will **never** DM you first.\n• Nobody needs your **seed phrase**.\n• There is **no surprise mint or airdrop** outside #official-links.\n• Report impersonators with a **Report a scam** ticket." }],
  },
  {
    key: "music", label: "Music / artist community", color: "#8B5CF6", tone: "friendly", memberRole: "Listener",
    match: [/\b(music|band|rapper|producer|beats?|label|album|songs?|singer|dj|demos?|spotify)\b/i],
    staff: [{ key: "moderator", name: "Moderator", color: "#A78BFA", preset: "moderator", hoist: true }],
    extraRoles: [{ key: "artist", name: "Artist", color: "#C4B5FD", preset: "member", hoist: true }], pings: [{ key: "ping_releases", label: "New releases", emoji: "🎵" }],
    info: [{ key: "links", name: "listen-here", emoji: "🎧", readOnly: true }],
    sections: [{ key: "music", name: "Music", emoji: "🎵", channels: [{ key: "releases", name: "releases", emoji: "🎵", type: "announcement", readOnly: true }, { key: "share_music", name: "share-your-music", emoji: "🎤", slowmode: 300 }, { key: "feedback", name: "feedback", emoji: "🗣️", type: "forum" }] }, { key: "community", name: "Community", emoji: "💬", channels: [{ key: "general", name: "general", emoji: "💬" }] }, { key: "voice", name: "Voice", emoji: "🔊", channels: [vc("vc_listen", "Listening Party"), vc("vc_studio", "Studio", 4)] }],
    panels: [{ key: "support", name: "Contact", channel: supportChannel("contact"), title: "📨 Contact", description: "Demos, bookings and support.", tickets: [
      { label: "Demo submission", emoji: "🎧", description: "Send us your track", questions: [q("Artist name"), q("Track link (SoundCloud, Drive…)"), q("Genre and a line about it", true)] },
      { label: "Booking", emoji: "📅", description: "Shows and features", staff: ["admin"], questions: [q("Event / project"), q("Date, location and budget", true)] }, GENERAL] }],
    features: ["announcements", "faq", "leveling"],
    rules: ["**Self-promo only in #share-your-music.**"],
    faq: [], posts: [],
  },
  {
    key: "community", label: "Community / hangout", color: "#DC143C", tone: "friendly", memberRole: "Member",
    match: [/\b(community|hangout|friends|chill|social|chat server|anime|fandom|memes)\b/i],
    staff: [{ key: "moderator", name: "Moderator", color: "#F43F5E", preset: "moderator", hoist: true }, { key: "support", name: "Helper", color: "#FB7185", preset: "support", hoist: true }],
    extraRoles: [{ key: "regular", name: "Regular", color: "#A3A3A3", preset: "cosmetic", hoist: true }],
    pings: [{ key: "ping_events", label: "Events", emoji: "🎉" }, { key: "ping_giveaways", label: "Giveaways", emoji: "🎁" }],
    info: [],
    sections: [
      { key: "community", name: "Community", emoji: "💬", channels: [{ key: "general", name: "general", emoji: "💬" }, { key: "introductions", name: "introductions", emoji: "👋", slowmode: 60 }, { key: "media", name: "media", emoji: "📸", slowmode: 10 }, { key: "memes", name: "memes", emoji: "😂", slowmode: 5 }, { key: "events", name: "events", emoji: "🎉", readOnly: true }, { key: "suggestions", name: "suggestions", emoji: "💡", type: "forum" }] },
      { key: "voice", name: "Voice", emoji: "🔊", channels: [vc("vc_lounge", "Lounge"), vc("vc_chill", "Chill"), vc("vc_music", "Music")] },
    ],
    panels: [{ key: "support", name: "Support", channel: supportChannel(), title: "🎫 Talk to staff", description: "Open a private ticket.", tickets: [GENERAL, REPORT, APPEAL, PARTNER] }],
    features: ["announcements", "leveling", "giveaways", "verification", "faq", "suggestions"],
    rules: [], faq: [], posts: [],
  },
];

// Specific types first so they win ties against generic ones.
const PRIORITY = ["minecraft", "fivem", "shop", "esports", "crypto", "saas", "agency", "art", "music", "creator", "developer", "education", "roleplay", "gaming", "community"];
ARCHETYPES.sort((a, b) => PRIORITY.indexOf(a.key) - PRIORITY.indexOf(b.key));

export const archetype = (key: string) => ARCHETYPES.find((a) => a.key === key);

/** Best archetype for some text (request + existing server names). Ties go to the more specific one (earlier in the list). */
export function detectArchetype(text: string): Archetype {
  let best = ARCHETYPES[ARCHETYPES.length - 1], score = 0;
  for (const a of ARCHETYPES) {
    const s = a.match.reduce((n, re) => n + (text.match(new RegExp(re.source, "gi"))?.length ?? 0), 0);
    if (s > score) { best = a; score = s; }
  }
  return best;
}
