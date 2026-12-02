import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { AccountView } from "./view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account & security" };

export default async function Page() {
  const s = await getSession();
  if (!s) redirect("/?next=/account");
  return <AccountView user={s.user} />;
}
