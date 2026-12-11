"use client";

import Link from "next/link";
import { useState } from "react";

import { api } from "../client";
import { longDate, plural } from "../format";
import type { Favourite } from "../types";
import { ui } from "../ui";
import { useAction } from "../useAction";
import { ConfirmDialog } from "./ConfirmDialog";

/**
 * One favourite (BON-02) on the saved page: a public trip or a hotel, with
 * a way to take it off the list (DELETE /favourites/:type/:id). Something no
 * longer available (made private, hidden, deleted, hotel closed) stays
 * listed, greyed, so it can still be removed.
 */
export function SavedItem({ item, place }: { item: Favourite; place: string }) {
  const [confirming, setConfirming] = useState(false);
  const [gone, setGone] = useState(false);
  const remove = useAction();
  const isHotel = item.type === "hotel";
  const title = isHotel ? item.hotel?.name : item.itinerary?.title;
  const href = !item.available ? null : isHotel ? `/hotels/${item.id}/reviews` : `/itineraries/public/${item.id}`;
  if (gone) return null;

  return (
    <article className={`panel flex h-full flex-col gap-3 p-5 ${item.available ? "" : "opacity-60"}`}>
      <span className={`${ui.badge} self-start ${isHotel ? "bg-navy text-cream-light" : "border border-navy text-navy"}`}>{isHotel ? "Hotel" : "Trip"}</span>
      <h3 className="font-display text-lg font-bold italic leading-snug tracking-[-0.02em] text-navy">
        {href ? (
          <Link href={href} className="hover:text-magenta hover:underline hover:underline-offset-4">
            {title}
          </Link>
        ) : (
          (title ?? (isHotel ? "A hotel" : "A trip"))
        )}
      </h3>
      {item.available ? (
        <p className="text-sm text-navy/75">
          {isHotel && item.hotel && (
            <>
              {place}
              {item.hotel.starClass > 0 && <span className="ml-2 text-magenta">{"★".repeat(item.hotel.starClass)}</span>}
              {item.hotel.averageRating != null && <span className="text-navy/60"> · rated {item.hotel.averageRating.toFixed(1)}</span>}
            </>
          )}
          {!isHotel && item.itinerary && (
            <>
              {place} · {plural(item.itinerary.days, "day")} · from {longDate(item.itinerary.startDate.slice(0, 10))}
            </>
          )}
        </p>
      ) : (
        <p className="text-sm font-semibold text-navy">
          No longer available: {isHotel ? "the hotel is not taking bookings." : "the trip was made private or removed."}
        </p>
      )}
      <p className="mt-auto text-xs text-navy/55">Saved {longDate(item.savedAt.slice(0, 10))}</p>
      <button type="button" className={`${ui.link} self-start`} onClick={() => setConfirming(true)}>
        Remove
      </button>
      <ConfirmDialog
        open={confirming}
        title="Remove from your favourites?"
        message={`${title ?? "This item"} will no longer be in your saved list. You can save it again later.`}
        confirmLabel="Remove"
        busy={remove.busy}
        error={remove.error}
        onConfirm={async () => {
          // Gone from the list at once; back, with the dialog and its error, if the removal fails
          setConfirming(false);
          setGone(true);
          const done = await remove.run(() => api(`/favourites/${item.type}/${item.id}`, { method: "DELETE" }));
          if (!done.ok) {
            setGone(false);
            setConfirming(true);
          }
        }}
        onCancel={() => {
          setConfirming(false);
          remove.setError(null);
        }}
      />
    </article>
  );
}
