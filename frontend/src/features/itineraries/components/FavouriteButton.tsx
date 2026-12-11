"use client";

import { useState } from "react";

import { api } from "../client";
import type { FavouriteType } from "../types";
import { ui } from "../ui";
import { useAction } from "../useAction";

/**
 * BON-02: save a public itinerary or a hotel to my favourites, or take it
 * off again (PUT and DELETE /favourites/:type/:id). Saving is undone with
 * one more click, so it asks for no confirmation.
 */
export function FavouriteButton({ type, id, saved: initial, compact = false }: { type: FavouriteType; id: string; saved: boolean; compact?: boolean }) {
  const [saved, setSaved] = useState(initial);
  const { busy, error, run } = useAction();
  const what = type === "hotel" ? "hotel" : "trip";

  // Flips at once; flips back with the error if the backend refuses
  async function toggle() {
    const was = saved;
    setSaved(!was);
    const done = await run(() => api(`/favourites/${type}/${id}`, { method: was ? "DELETE" : "PUT" }), { refresh: false });
    if (!done.ok) setSaved(was);
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-pressed={saved}
        aria-label={compact ? (saved ? `Remove this ${what} from your favourites` : `Save this ${what} to your favourites`) : undefined}
        className={compact ? `${ui.link} inline-flex items-center gap-1` : ui.secondary}
      >
        <Heart filled={saved} />
        {saved ? "Saved" : "Save"}
      </button>
      {error && (
        <span role="alert" className="text-xs font-semibold text-magenta-deep">
          {error}
        </span>
      )}
    </span>
  );
}

export function Heart({ filled }: { filled: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4">
      <path
        d="M12 20.5S3.5 15 3.5 9.2A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8.5 2.2C20.5 15 12 20.5 12 20.5Z"
        fill={filled ? "var(--color-magenta)" : "none"}
        stroke="var(--color-navy)"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}
