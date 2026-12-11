"use client";
import { useActionState } from "react";
import { restoreWarnings } from "@/app/account/restore-warnings";

export function CapacityWarnings({
  automatic,
  viewerId,
}: {
  automatic: boolean;
  viewerId: string;
}) {
  const [message, restore, pending] = useActionState(
    restoreWarnings.bind(null, viewerId),
    "",
  );
  return (
    <section className="surface-card">
      <h2>Capacity warnings</h2>
      <p>
        {automatic
          ? "Starting a run at the 50-run limit automatically deletes your oldest unfinished run and its saved choices."
          : "At the 50-run limit, you’ll be asked before your oldest unfinished run is deleted."}
      </p>
      {automatic && (
        <form action={restore}>
          <button className="button button-secondary" disabled={pending}>
            Restore capacity warnings
          </button>
        </form>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
