"use client";
import type { ReactNode } from "react";
import { useGuildConfig } from "@/components/guild";
import { SaveBar, Skeleton } from "@/components/ui";
import { Invites, Logging, Rules, Starboard, Stats, Sticky, Suggestions, Voice } from "../tools/view";
import { Fun, Modmail, Profile } from "../bot/view";
import { Community } from "../settings/view";
import { Autopilot } from "../setup/view";
import { Welcome } from "../automation/view";
import { Protection } from "../security/view";
import { Automod, Escalation, ModSettings } from "../moderation/view";
import { Settings as TicketSettings } from "../tickets/view";

/** Settings for components that take the config as props, with their own save bar. */
function WithConfig({ children }: { children: (c: NonNullable<ReturnType<typeof useGuildConfig>["config"]>, cfg: ReturnType<typeof useGuildConfig>) => ReactNode }) {
  const cfg = useGuildConfig();
  if (!cfg.config) return <Skeleton h={240} />;
  return <>{children(cfg.config, cfg)}<SaveBar dirty={cfg.dirty} saving={cfg.saving} onSave={cfg.save} onReset={cfg.reset} /></>;
}

/** Each feature's settings, shown in a panel from its card on the Features page. */
export const FEATURE_PANELS: Record<string, () => ReactNode> = {
  automod: () => <WithConfig>{(c, cfg) => <div className="stack" style={{ gap: 16 }}><Automod c={c.automod} set={(p) => cfg.update("automod", p)} /><Escalation c={c.moderation} set={(p) => cfg.update("moderation", p)} /><ModSettings c={c} cfg={cfg} /></div>}</WithConfig>,
  antiraid: () => <WithConfig>{(c, cfg) => <Protection c={c} cfg={cfg} />}</WithConfig>,
  scam: () => <WithConfig>{(c, cfg) => <Protection c={c} cfg={cfg} />}</WithConfig>,
  impersonation: () => <WithConfig>{(c, cfg) => <Protection c={c} cfg={cfg} />}</WithConfig>,
  reputation: () => <WithConfig>{(c, cfg) => <Protection c={c} cfg={cfg} />}</WithConfig>,
  verification: () => <WithConfig>{(c, cfg) => <Protection c={c} cfg={cfg} />}</WithConfig>,
  logs: () => <WithConfig>{(c, cfg) => <Logging c={c} cfg={cfg} />}</WithConfig>,
  invites: () => <WithConfig>{(c, cfg) => <><Logging c={c} cfg={cfg} /><div className="mt"><Invites c={c} cfg={cfg} /></div></>}</WithConfig>,
  welcome: () => <Welcome />,
  restoreRoles: () => <Autopilot />,
  autopilot: () => <Autopilot />,
  leveling: () => <Community />, economy: () => <Community />, achievements: () => <Community />, giveaways: () => <Community />,
  suggestions: () => <WithConfig>{(c, cfg) => <Suggestions c={c} cfg={cfg} />}</WithConfig>,
  starboard: () => <WithConfig>{(c, cfg) => <Starboard c={c} cfg={cfg} />}</WithConfig>,
  voice: () => <WithConfig>{(c, cfg) => <Voice c={c} cfg={cfg} />}</WithConfig>,
  stats: () => <WithConfig>{(c, cfg) => <Stats c={c} cfg={cfg} />}</WithConfig>,
  channelRules: () => <WithConfig>{(c, cfg) => <Rules c={c} cfg={cfg} />}</WithConfig>,
  sticky: () => <WithConfig>{(c, cfg) => <Sticky c={c} cfg={cfg} />}</WithConfig>,
  counting: () => <Fun />, bump: () => <Fun />,
  modmail: () => <Modmail />,
  cards: () => <Profile />,
  tickets: () => <TicketSettings />,
};
