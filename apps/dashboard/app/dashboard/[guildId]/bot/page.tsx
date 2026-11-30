import { gate } from "@/lib/gate";
import { BotView } from "./view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Bot" };

export default async function Page({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  await gate(guildId, "bot");
  return <BotView />;
}
