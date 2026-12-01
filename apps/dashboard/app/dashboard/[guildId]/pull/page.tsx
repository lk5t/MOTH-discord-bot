import { gate } from "@/lib/gate";
import { PullView } from "./view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Member Pull" };

export default async function Page({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  await gate(guildId, "pull");
  return <PullView />;
}
