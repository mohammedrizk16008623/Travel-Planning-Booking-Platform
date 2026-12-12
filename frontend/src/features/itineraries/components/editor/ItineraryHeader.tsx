"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { refreshPostsWithTrips } from "../../actions";
import { api } from "../../client";
import { dateRange, plural } from "../../format";
import type { Country, ItineraryDetail } from "../../types";
import { ui } from "../../ui";
import { useAction } from "../../useAction";
import { ConfirmDialog } from "../ConfirmDialog";
import { VisibilityBadge } from "../ItineraryCard";
import { ItineraryForm } from "../ItineraryForm";
import { Alert } from "./fields";

/**
 * The trip's title, countries and dates (ITN-01), whether others can see it
 * (ITN-20), the PDF (ITN-28) and deleting it.
 */
export function ItineraryHeader({ itinerary, countries }: { itinerary: ItineraryDetail; countries: Country[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const visibility = useAction();
  const remove = useAction();
  const countryName = (code: string) => countries.find((c) => c.code === code)?.name ?? code;
  const isPublic = itinerary.visibility === "public";

  return (
    <section className="panel p-6 sm:p-8">
      {editing ? (
        <>
          <p className={`${ui.label} mb-4`}>Edit trip</p>
          <ItineraryForm countries={countries} itinerary={itinerary} onDone={() => setEditing(false)} />
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className={ui.label}>Trip</p>
              <h1 className={ui.title}>{itinerary.title}</h1>
            </div>
            <VisibilityBadge visibility={itinerary.visibility} hidden={itinerary.isHidden} />
          </div>
          <ul className="mt-4 flex flex-wrap gap-1.5">
            {itinerary.countries.map((code) => (
              <li key={code} className={ui.chip}>
                <span className="italic">{code}</span> {countryName(code)}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm font-semibold text-navy">
            {dateRange(itinerary.startDate, itinerary.endDate)} · {plural(itinerary.dayCount, "day")}
          </p>
          {itinerary.clonedFrom && (
            <p className={`${ui.muted} mt-1`}>
              Based on{" "}
              <a href={`/itineraries/public/${itinerary.clonedFrom.itineraryId}`} className="font-semibold underline underline-offset-4">
                a trip by {itinerary.clonedFrom.authorName}
              </a>
            </p>
          )}
          {itinerary.isHidden && <p className={`${ui.error} mt-4`}>An administrator has hidden this trip, so it does not appear in public search.</p>}

          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
            <button type="button" className={ui.secondary} onClick={() => setEditing(true)}>
              Edit details
            </button>
            <button
              type="button"
              className={ui.secondary}
              disabled={visibility.busy}
              onClick={() =>
                visibility.run(async () => {
                  await api(`/itineraries/${itinerary.id}`, { method: "PATCH", body: { visibility: isPublic ? "private" : "public" } });
                  await refreshPostsWithTrips().catch(() => {});
                })
              }
            >
              {visibility.busy ? "Saving…" : isPublic ? "Make private" : "Make public"}
            </button>
            <a href={`/api/itineraries/${itinerary.id}/pdf`} className={ui.ghost} download>
              Download PDF
            </a>
            <button type="button" className={`${ui.link} ml-auto`} onClick={() => setConfirming(true)}>
              Delete trip
            </button>
          </div>
          <p className={`${ui.muted} mt-3`}>
            {isPublic
              ? "Anyone can find this trip in Explore and copy it. They cannot change yours."
              : "Only you can see this trip."}
          </p>
          <Alert error={visibility.error} />
        </>
      )}

      <ConfirmDialog
        open={confirming}
        title="Delete this trip?"
        message={`"${itinerary.title}" and all of its days, activities and costs will be deleted. Copies other travellers made of it stay theirs.`}
        confirmLabel="Delete trip"
        busy={remove.busy}
        error={remove.error}
        onConfirm={async () => {
          const done = await remove.run(
            async () => {
              await api(`/itineraries/${itinerary.id}`, { method: "DELETE" });
              await refreshPostsWithTrips().catch(() => {});
            },
            { refresh: false },
          );
          if (done.ok) router.replace("/itineraries");
        }}
        onCancel={() => {
          setConfirming(false);
          remove.setError(null);
        }}
      />
    </section>
  );
}
