/**
 * Member pull planning: which backed-up members to bring in and which roles
 * they get in the new server. Pure — no DB or Discord.
 */
import { z } from "zod";

export const pullOptionsSchema = z.object({
  /** Only these members (empty = everyone who matches the other filters). */
  memberIds: z.array(z.string().regex(/^\d{15,22}$/)).max(5000).default([]),
  /** Only members backed up on/after / before this date (ISO). */
  since: z.string().datetime().nullable().default(null),
  until: z.string().datetime().nullable().default(null),
  /** Only members who had one of these roles (by name) in the old server. */
  hadRoles: z.array(z.string().max(100)).max(50).default([]),
  /** Stop after this many members (0 = no limit). */
  limit: z.number().int().min(0).max(100_000).default(0),
  /** Give back old roles that exist in the new server under the same name (never staff/admin roles). */
  restoreRoles: z.boolean().default(true),
  restoreNicknames: z.boolean().default(true),
  /** Extra roles every pulled member gets (plus the verified role, if any). */
  giveRoleIds: z.array(z.string().regex(/^\d{15,22}$/)).max(10).default([]),
  /** DM each member after they're added. */
  dm: z.boolean().default(true),
  /** Order: oldest backups first, or most recent first. */
  order: z.enum(["oldest", "newest"]).default("oldest"),
  speed: z.enum(["safe", "normal", "fast"]).default("normal"),
}).prefault({});
export type PullOptions = z.infer<typeof pullOptionsSchema>;

export const PULL_DELAY_MS: Record<PullOptions["speed"], number> = { safe: 1200, normal: 450, fast: 200 };

export interface BackupRow { userId: string; username: string; roleNames: string[]; createdAt: Date; revoked: boolean }

/** The members a pull would bring in, in order. */
export function selectForPull<T extends BackupRow>(rows: T[], o: PullOptions, present: Set<string> = new Set()): { pull: T[]; already: number; revoked: number; filtered: number } {
  const ids = o.memberIds.length ? new Set(o.memberIds) : null;
  const had = o.hadRoles.map((r) => r.toLowerCase());
  const since = o.since ? Date.parse(o.since) : null, until = o.until ? Date.parse(o.until) : null;
  let already = 0, revoked = 0, filtered = 0;
  const pull: T[] = [];
  const sorted = [...rows].sort((a, b) => (o.order === "newest" ? -1 : 1) * (a.createdAt.getTime() - b.createdAt.getTime()));
  for (const r of sorted) {
    if (ids && !ids.has(r.userId)) { filtered++; continue; }
    if ((since && r.createdAt.getTime() < since) || (until && r.createdAt.getTime() > until)) { filtered++; continue; }
    if (had.length && !r.roleNames.some((n) => had.includes(n.toLowerCase()))) { filtered++; continue; }
    if (r.revoked) { revoked++; continue; }
    if (present.has(r.userId)) { already++; continue; }
    if (o.limit && pull.length >= o.limit) { filtered++; continue; }
    pull.push(r);
  }
  return { pull, already, revoked, filtered };
}

export interface RoleLike { id: string; name: string; managed: boolean; editable: boolean; dangerous: boolean }

/** Matches old role names to roles in the new server. Skips @everyone, bot roles, roles MOTH can't give and anything with staff powers. */
export function mapRoles(names: string[], target: RoleLike[]): string[] {
  const byName = new Map<string, RoleLike>();
  for (const r of target) if (!byName.has(r.name.toLowerCase())) byName.set(r.name.toLowerCase(), r);
  const out = new Set<string>();
  for (const n of names) {
    const r = byName.get(n.toLowerCase());
    if (r && r.name !== "@everyone" && !r.managed && r.editable && !r.dangerous) out.add(r.id);
  }
  return [...out];
}

export const estimatePullSeconds = (n: number, speed: PullOptions["speed"]) => Math.ceil((n * (PULL_DELAY_MS[speed] + 350)) / 1000);
