import { NextResponse } from "next/server";
import { destroySession, SESSION_COOKIE } from "@/lib/session";
import { env } from "@/lib/env";

export async function POST(req: Request) {
  // Only this site can sign you out (stops other sites logging you out).
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== new URL(env().DASHBOARD_URL).host && origin !== new URL(req.url).origin) return new NextResponse("Cross-site request blocked", { status: 403 });
  await destroySession();
  const res = NextResponse.redirect(`${env().DASHBOARD_URL.replace(/\/$/, "")}/`, 303);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
