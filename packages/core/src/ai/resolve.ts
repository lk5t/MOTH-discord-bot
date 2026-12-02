import { and, eq, gte, isNull, sql } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { aiProviders, aiUsage } from "../db/schema.js";
import { decryptSecret } from "../crypto.js";
import { AIClient, type AIProviderKind } from "./provider.js";

/**
 * Resolves the AI client for a guild: guild-selected provider → guild default →
 * instance-wide default (DB) → environment variables. Returns null if none.
 */
export async function resolveAIClient(guildId: string | null, providerId?: string | null): Promise<AIClient | null> {
  const db = getDb();
  let row: typeof aiProviders.$inferSelect | undefined;
  if (providerId) {
    [row] = await db.select().from(aiProviders).where(eq(aiProviders.id, providerId)).limit(1);
    if (row && row.guildId && row.guildId !== guildId) row = undefined; // never cross guild boundaries
  }
  if (!row && guildId) [row] = await db.select().from(aiProviders).where(and(eq(aiProviders.guildId, guildId), eq(aiProviders.isDefault, true))).limit(1);
  if (!row) [row] = await db.select().from(aiProviders).where(and(isNull(aiProviders.guildId), eq(aiProviders.isDefault, true))).limit(1);
  if (row) {
    return new AIClient({
      kind: row.kind, model: row.model, baseUrl: row.baseUrl, temperature: row.temperature, timeoutMs: row.kind === "ollama" ? 600_000 : undefined,
      apiKey: row.apiKeyEnc ? decryptSecret(row.apiKeyEnc) : null,
    });
  }
  const kind = process.env.AI_PROVIDER as AIProviderKind | "none" | undefined;
  if (kind && kind !== "none" && process.env.AI_MODEL) {
    const timeoutMs = Number(process.env.AI_TIMEOUT_MS) || (kind === "ollama" ? 600_000 : undefined);
    return new AIClient({ kind, model: process.env.AI_MODEL, baseUrl: process.env.AI_BASE_URL || undefined, apiKey: process.env.AI_API_KEY || undefined, timeoutMs });
  }
  return null;
}

export async function recordAIUsage(entry: { guildId: string | null; userId?: string | null; feature: string; providerKind?: string; inputTokens: number; outputTokens: number }) {
  await getDb().insert(aiUsage).values({ ...entry, userId: entry.userId ?? null }).catch(() => undefined);
}

export async function aiRequestsToday(guildId: string, userId: string): Promise<number> {
  const since = new Date(); since.setUTCHours(0, 0, 0, 0);
  const [{ n }] = await getDb().select({ n: sql<number>`count(*)` }).from(aiUsage).where(and(eq(aiUsage.guildId, guildId), eq(aiUsage.userId, userId), gte(aiUsage.createdAt, since)));
  return Number(n);
}

const installed = new Map<string, { at: number; models: string[] }>();
async function ollamaHas(baseUrl: string, model: string): Promise<boolean> {
  const root = baseUrl.replace(/\/v1\/?$/, "").replace(/\/$/, "");
  let c = installed.get(root);
  if (!c || Date.now() - c.at > 5 * 60_000) {
    const r = await fetch(`${root}/api/tags`, { signal: AbortSignal.timeout(3000) }).then((x) => x.json() as Promise<{ models?: { name: string }[] }>).catch(() => null);
    c = { at: Date.now(), models: r?.models?.map((m) => m.name) ?? [] };
    installed.set(root, c);
  }
  return c.models.some((m) => m === model || m === `${model}:latest`);
}

/**
 * The Architect's AI. On local AI it uses the bigger design model
 * (AI_ARCHITECT_MODEL, e.g. qwen2.5:7b) once it's downloaded — better at
 * understanding what you asked for — and the everyday model until then.
 */
export async function resolveArchitectAI(guildId: string | null, providerId?: string | null): Promise<{ ai: AIClient | null; budgetMs: number }> {
  const ai = await resolveAIClient(guildId, providerId);
  const env = Number(process.env.ARCHITECT_AI_BUDGET_MS) || 0;
  if (!ai) return { ai, budgetMs: env || 30_000 };
  if (ai.config.kind !== "ollama") return { ai, budgetMs: env || 60_000 };
  const big = process.env.AI_ARCHITECT_MODEL;
  const base = ai.config.baseUrl || process.env.AI_BASE_URL || "http://ollama:11434/v1";
  if (big && big !== ai.config.model && await ollamaHas(base, big)) {
    return { ai: new AIClient({ ...ai.config, model: big, baseUrl: base }), budgetMs: env || 150_000 };
  }
  return { ai, budgetMs: env || 45_000 };
}
