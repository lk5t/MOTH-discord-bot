/** Shared navigation for the sidebar, mobile tabs and command search. */
export type AreaKey = "home" | "build" | "safety" | "community" | "settings";
export interface Area { key: AreaKey; label: string; icon: string; pages: { key: string; label: string; keywords?: string }[] }

export const AREAS: Area[] = [
  { key:"home", label:"Home", icon:"overview", pages:[
    {key:"overview",label:"Overview",keywords:"dashboard activity health stats"},
    {key:"analytics",label:"Analytics",keywords:"growth messages charts heatmap"},
    {key:"features",label:"Features",keywords:"switch toggle enable disable"},
  ]},
  { key:"build", label:"Build", icon:"architect", pages:[
    {key:"setup",label:"Quick setup",keywords:"autopilot packs organise repair"},
    {key:"architect",label:"Architect",keywords:"AI redesign layout channels roles template blueprint"},
    {key:"tools",label:"Server tools",keywords:"logs voice rooms suggestions starboard channel rules sticky stats invites"},
  ]},
  { key:"safety", label:"Safety", icon:"security", pages:[
    {key:"moderation",label:"Moderation",keywords:"cases warns bans automod appeals"},
    {key:"security",label:"Security",keywords:"raid lockdown verification scam reputation anti-nuke"},
    {key:"members",label:"Members",keywords:"users profiles roles give everyone bulk assign verified"},
    {key:"pull",label:"Member backups",keywords:"member pull restore join servers for you invite rebuild migrate move server"},
  ]},
  { key:"community", label:"Community", icon:"members", pages:[
    {key:"tickets",label:"Tickets",keywords:"support panel transcripts ai assistant knowledge faq answers"},
    {key:"automation",label:"Automation",keywords:"workflows recipes welcome role menus"},
    {key:"commands",label:"Commands",keywords:"custom slash triggers"},
    {key:"bot",label:"Bot tools",keywords:"game updates steam youtube feeds scheduled posts applications modmail bump counting cards nickname"},
  ]},
  { key:"settings", label:"Settings", icon:"settings", pages:[
    {key:"settings",label:"Server settings",keywords:"general logging colour backups access history leveling economy"},
    {key:"ai",label:"AI settings",keywords:"provider model personality ask"},
    {key:"system",label:"System",keywords:"health version services"},
  ]},
];

export const areaOf = (page: string): Area => AREAS.find((a) => a.pages.some((p) => p.key === page)) ?? AREAS[0];
