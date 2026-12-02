import { z } from "zod";
import { ApiError, body, checkOrigin, handleError, json } from "@/lib/api";
import { getSession, listSessions, revokeSessions, SESSION_COOKIE } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Your signed-in devices. */
export async function GET() {
  try {
    const s = await getSession();
    if (!s) throw new ApiError(401, "Not signed in");
    return json({ sessions: await listSessions(s) });
  } catch (err) { return handleError(err); }
}

/** Sign out one device, every other device, or everywhere. */
export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const s = await getSession();
    if (!s) throw new ApiError(401, "Not signed in");
    const b = await body(req, z.object({ which: z.union([z.literal("others"), z.literal("all"), z.string().regex(/^[0-9a-f]{16}$/)]) }));
    const n = await revokeSessions(s, b.which);
    const res = json({ ok: true, signedOut: n });
    if (b.which === "all") res.cookies.delete(SESSION_COOKIE);
    return res;
  } catch (err) { return handleError(err); }
}
