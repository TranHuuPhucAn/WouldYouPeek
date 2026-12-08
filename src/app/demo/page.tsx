import { isSamplePreview } from "@/lib/sample-preview/mode";
import { redirect } from "next/navigation";
import { TENZ_PLAYER_ID } from "@/contracts/player";
import { getPlayer } from "@/server/players/service";

export default async function DemoPage() {
  if (isSamplePreview()) redirect(`/library/players/${TENZ_PLAYER_ID}`);
  const player = await getPlayer(TENZ_PLAYER_ID);
  redirect(player ? `/library/players/${player.id}` : "/library");
}
