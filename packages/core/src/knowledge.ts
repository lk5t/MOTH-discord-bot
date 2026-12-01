/**
 * Server knowledge: picking the entries relevant to a question, and the
 * prompts the ticket assistant and smart answers use. Pure — no DB or Discord.
 */

const STOP = new Set(("a an and are as at be but by can could do does did for from get got had has have hello hey hi how i i'm im if in is it its it's just me my no not of on or our please so some that the whats hows thats dont didnt cant wont their them then there this to up us was we what when where which who why will with would you your yours thanks thank help need want any know").split(" "));

/** Lower-case content words, lightly stemmed so "payments"/"payment"/"paying" meet. */
export function keywords(text: string): string[] {
  const words = text.toLowerCase().replace(/<[@#&!:a-z0-9_]+>/g, " ").match(/[a-z0-9][a-z0-9'+-]*/g) ?? [];
  return [...new Set(words.map(stem).filter((w) => w.length > 1 && !STOP.has(w)))];
}

function stem(w: string): string {
  return w.replace(/'s$/, "").replace(/'/g, "").replace(/(ies)$/, "y").replace(/(ing|ed|s)$/, (m, _g, i: number) => (i >= 3 ? "" : m)).replace(/(.{3,})e$/, "$1");
}

export interface KnowledgeEntry { id: number; question: string; answer: string }

/** How well an entry matches a question, 0–1 (share of the question's words it covers, question words weighted higher). */
export function matchScore(query: string, entry: Pick<KnowledgeEntry, "question" | "answer">): number {
  const q = keywords(query);
  if (!q.length) return 0;
  const inQ = new Set(keywords(entry.question));
  const inA = new Set(keywords(entry.answer));
  let s = 0;
  for (const w of q) s += inQ.has(w) ? 1 : inA.has(w) ? 0.4 : 0;
  return Math.min(1, s / Math.min(q.length, 6));
}

/** The most relevant entries for a question, best first. */
export function relevantKnowledge<T extends KnowledgeEntry>(query: string, entries: T[], limit = 5, min = 0.25): (T & { score: number })[] {
  return entries.map((e) => ({ ...e, score: matchScore(query, e) })).filter((e) => e.score >= min).sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Heuristic: does this message ask something? */
export function looksLikeQuestion(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (t.length < 12 || t.length > 600) return false;
  return t.includes("?") || /^(how|what|where|when|why|who|which|can|could|does|do|is|are|will|should|anyone know|any way)\b/.test(t);
}

export const STAFF_TOKEN = "[STAFF]";

export function ticketAssistantPrompt(o: { server: string; assistant: string; category: string; knowledge: string; info: string; learned: { question: string; answer: string }[] }): string {
  return [
    `You are ${o.assistant}, the support assistant for the Discord server "${o.server}". A member opened a "${o.category}" ticket and staff haven't replied yet. Help them in the meantime.`,
    "Rules:",
    "- Answer from the server knowledge below. If it doesn't cover the question, say you're not sure and that staff will follow up — never invent prices, links, policies or promises.",
    "- If they haven't described the problem fully, ask for the one or two details staff will need (order ID, username, screenshots, steps to reproduce…).",
    "- Never ask for passwords, payment card details or personal information. Never promise refunds, unbans, payouts or exceptions.",
    "- You can't do anything on their account. Anything that needs a staff action (refunds, payments, appeals, purchases not received, account or role changes, reports about other members) — gather the details, then end your reply with the exact token " + STAFF_TOKEN + ".",
    "- Be warm and brief: under 120 words, plain Discord markdown, no headings. Don't say you are human.",
    o.knowledge.trim() && `\nServer knowledge from the owner:\n${o.knowledge.trim().slice(0, 6000)}`,
    o.learned.length && `\nAnswers staff gave in past tickets:\n${o.learned.map((l) => `Q: ${l.question}\nA: ${l.answer}`).join("\n\n").slice(0, 4000)}`,
    o.info.trim() && `\nFrom the server's info channels:\n${o.info.trim().slice(0, 3000)}`,
  ].filter(Boolean).join("\n");
}

export const LEARN_PROMPT = `You read a solved Discord support ticket and write ONE reusable FAQ entry from what staff answered, so future members with the same problem can be helped instantly.
Reply with JSON only: {"question": "...", "answer": "..."} — or {"skip": true} if staff's answer was specific to this one person (e.g. they just issued a refund, banned someone, checked an account) or nothing reusable was said.
- question: the general problem, one sentence, no names.
- answer: the general fix or policy staff gave, max 80 words, no names, IDs, order numbers or personal details.`;

/** Parses the learner's JSON reply. */
export function parseLearned(text: string): { question: string; answer: string } | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]) as { question?: unknown; answer?: unknown; skip?: unknown };
    if (j.skip || typeof j.question !== "string" || typeof j.answer !== "string") return null;
    const question = j.question.trim().slice(0, 300), answer = j.answer.trim().slice(0, 800);
    return question.length > 8 && answer.length > 8 ? { question, answer } : null;
  } catch { return null; }
}
