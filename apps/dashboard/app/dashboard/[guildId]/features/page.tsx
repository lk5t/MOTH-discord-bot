import { gate } from "@/lib/gate";
import { FeaturesView } from "./view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Features" };

export default async function Page({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  await gate(guildId, "features");
  return <FeaturesView />;
}
