"use client";

import { useEffect, useId, useState } from "react";

import type { ItinerarySummary, Page } from "../types";
import { ui } from "../ui";

/** BLG-13 (optional): attach one of my itineraries to the post. */
export function ItineraryPicker({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (itineraryId: string | null) => void;
}) {
  const id = useId();
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error" }
    | { status: "ready"; itineraries: ItinerarySummary[]; more: boolean }
  >({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    fetch("/api/itineraries", { credentials: "same-origin" })
      .then(async (response) => {
        if (!response.ok) throw new Error("load failed");
        const page = (await response.json()) as Page<ItinerarySummary>;
        if (!cancelled)
          setState({
            status: "ready",
            itineraries: page.items,
            more: page.totalPages > 1,
          });
      })
      .catch(() => !cancelled && setState({ status: "error" }));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div>
      <label htmlFor={id} className={ui.label}>
        Attach an itinerary <span className={ui.muted}>(optional)</span>
      </label>
      {state.status === "loading" && (
        <div className={`${ui.skeleton} h-9 w-full`} aria-busy="true" />
      )}
      {state.status === "error" && (
        <p className={ui.muted}>Your itineraries could not be loaded right now.</p>
      )}
      {state.status === "ready" &&
        (state.itineraries.length === 0 && !value ? (
          <p className={ui.muted}>You have no itineraries yet.</p>
        ) : (
          <>
            <select
              id={id}
              className={ui.input}
              value={value ?? ""}
              onChange={(event) => onChange(event.target.value || null)}
              aria-describedby={`${id}-hint`}
            >
              <option value="">No itinerary</option>
              {value && !state.itineraries.some((it) => it.id === value) && (
                <option value={value}>Currently attached itinerary</option>
              )}
              {state.itineraries.map((itinerary) => (
                <option key={itinerary.id} value={itinerary.id}>
                  {itinerary.title}
                </option>
              ))}
            </select>
            <p id={`${id}-hint`} className={ui.muted}>
              Readers see its title, countries and length.
              {state.more ? " Showing your 10 most recent itineraries." : ""}
            </p>
          </>
        ))}
    </div>
  );
}
