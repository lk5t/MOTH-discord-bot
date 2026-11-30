/**
 * Member reputation (0–100) from things that are hard to fake: account age,
 * time in the server, sustained activity, and a clean record. Pure.
 */
export interface ReputationInput {
  accountAgeDays: number; memberDays: number; messages: number; voiceMinutes: number;
  activeWarnings: number; seriousCases: number; verified: boolean; boosting: boolean;
}
export type ReputationTier = "new" | "member" | "trusted";
export interface Reputation { score: number; tier: ReputationTier; factors: { label: string; points: number }[] }

export function computeReputation(r: ReputationInput, trustedAt = 70): Reputation {
  const f: { label: string; points: number }[] = [];
  const add = (label: string, points: number) => { if (points) f.push({ label, points: Math.round(points) }); };
  add("Account age", Math.min(20, (r.accountAgeDays / 365) * 20));
  add("Time in this server", Math.min(25, (r.memberDays / 60) * 25));
  add("Messages", Math.min(25, Math.sqrt(r.messages) * 1.25));
  add("Voice time", Math.min(10, (r.voiceMinutes / 600) * 10));
  if (r.verified) add("Verified", 5);
  if (r.boosting) add("Server booster", 15);
  if (r.activeWarnings) add(`${r.activeWarnings} active warning${r.activeWarnings > 1 ? "s" : ""}`, -12 * r.activeWarnings);
  if (r.seriousCases) add("Past timeouts/kicks", -10 * r.seriousCases);
  const score = Math.max(0, Math.min(100, f.reduce((n, x) => n + x.points, 0)));
  const tier: ReputationTier = score >= trustedAt ? "trusted" : score < 20 || r.memberDays < 1 ? "new" : "member";
  return { score: Math.round(score), tier, factors: f };
}
