/** The dashboard's information architecture: six areas, each with a few pages. */
export type AreaKey = "home" | "features" | "build" | "safety" | "pull" | "community" | "settings";
export interface Area { key: AreaKey; label: string; icon: string; blurb: string; pages: { key: string; label: string; keywords?: string; /** Reachable (search, links) but not shown as a tab. */ hidden?: boolean }[] }

export const AREAS: Area[] = [
  { key: "home", label: "Home", icon: "overview", blurb: "Your server at a glance", pages: [
    { key: "overview", label: "Overview", keywords: "dashboard health stats" },
    { key: "analytics", label: "Analytics", keywords: "growth messages charts heatmap", hidden: true },
  ] },
  { key: "features", label: "Features", icon: "features", blurb: "Switch things on and off", pages: [
    { key: "features", label: "All features", keywords: "toggle enable disable" },
  ] },
  { key: "build", label: "Build", icon: "architect", blurb: "Design and set up your server", pages: [
    { key: "architect", label: "AI Architect", keywords: "redesign layout channels roles template blueprint" },
    { key: "setup", label: "Quick setup & Autopilot", keywords: "one click packs autopilot organise repair", hidden: true },
  ] },
  { key: "safety", label: "Safety", icon: "moderation", blurb: "Moderation and protection", pages: [
    { key: "moderation", label: "Moderation", keywords: "cases warns bans automod appeals" },
    { key: "security", label: "Security", keywords: "raid lockdown verification scam reputation anti-nuke" },
    { key: "members", label: "Members", keywords: "users profiles roles" },
  ] },
  { key: "pull", label: "Member Pull", icon: "download", blurb: "Back up members, pull them anywhere", pages: [
    { key: "pull", label: "Member Pull", keywords: "member backup restore pull join servers for you invite nuke rebuild migrate move server" },
  ] },
  { key: "community", label: "Community", icon: "bot", blurb: "Engagement, support and automation", pages: [
    { key: "bot", label: "Bot", keywords: "game updates steam youtube feeds scheduled posts applications modmail bump counting cards nickname" },
    { key: "tools", label: "Server tools", keywords: "logs voice rooms suggestions starboard channel rules sticky stats invites", hidden: true },
    { key: "tickets", label: "Tickets", keywords: "support panel transcripts ai assistant knowledge faq answers" },
    { key: "automation", label: "Automation", keywords: "workflows recipes welcome role menus" },
    { key: "commands", label: "Commands", keywords: "custom slash triggers" },
  ] },
  { key: "settings", label: "Settings", icon: "settings", blurb: "Server, AI and system", pages: [
    { key: "settings", label: "Server", keywords: "general logging colour backups access history leveling economy" },
    { key: "ai", label: "AI", keywords: "provider model personality ask" },
    { key: "system", label: "System", keywords: "health version services", hidden: true },
  ] },
];

export const areaOf = (page: string): Area => AREAS.find((a) => a.pages.some((p) => p.key === page)) ?? AREAS[0];
