"use client";

import { useRouter } from "next/navigation";

import { api } from "../client";
import type { ItineraryDetail } from "../types";
import { ui } from "../ui";
import { useAction } from "../useAction";

/** ITN-21: copy a public trip into a private one of my own, crediting its author */
export function CloneButton({ itineraryId }: { itineraryId: string }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <div className="flex flex-col items-start gap-2">
      <button
        type="button"
        className={ui.primary}
        disabled={busy}
        onClick={async () => {
          const done = await run(() => api<ItineraryDetail>(`/itineraries/${itineraryId}/clone`, { method: "POST" }), { refresh: false });
          if (done.ok) router.push(`/itineraries/${done.value.id}`);
        }}
      >
        <span>{busy ? "Copying…" : "Copy to my trips"}</span>
      </button>
      {error && (
        <p role="alert" className={ui.error}>
          {error}
        </p>
      )}
    </div>
  );
}
