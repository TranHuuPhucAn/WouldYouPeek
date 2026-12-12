import { isSamplePreview } from "@/lib/sample-preview/mode";
import { getCurrentAccount } from "@/server/auth/guards";
import { SessionStart } from "@/components/sessions/SessionStart";
import { redirect } from "next/navigation";
import { TENZ_PLAYER_ID } from "@/contracts/player";
import { getPlayer } from "@/server/players/service";

export default async function DemoPage() {
  if (isSamplePreview()) redirect(`/library/players/${TENZ_PLAYER_ID}`);
  const viewer = await getCurrentAccount();
  if (viewer?.emailVerified)
    return (
      <main className="page-shell">
        <div className="page-heading">
          <h1>Three-scenario demo</h1>
          <p>
            Play three decisions in order. Your progress is saved between
            visits.
          </p>
        </div>
        <SessionStart
          target={{ kind: "demo" }}
          viewer={viewer}
          returnTo="/demo"
        />
      </main>
    );
  const player = await getPlayer(TENZ_PLAYER_ID);
  redirect(player ? `/library/players/${player.id}` : "/library");
}
