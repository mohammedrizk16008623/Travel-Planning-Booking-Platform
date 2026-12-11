"use client";

import { useEffect, useId, useState, type FormEvent } from "react";

import { api } from "../../client";
import { money, shortDate } from "../../format";
import type { BookingLink } from "../../types";
import { ui } from "../../ui";
import { useAction } from "../../useAction";
import { Alert, Field, Toggle } from "./fields";

type Option = { key: string; type: "hotel" | "flight"; bookingId: string; label: string };

type HotelList = {
  items: { id: string; bookingReference: string | null; status: string; hotel: { name: string }; checkInDate: string; totalPrice: number; currency: string | null }[];
  meta: { totalPages: number };
};
type FlightList = {
  items: {
    id: string;
    bookingReference: string | null;
    status: string;
    route: string;
    /** The first departure, local to its airport */
    departureLocal: { date: string; time: string };
    totalPrice: number;
    currency: string;
  }[];
  meta: { totalPages: number };
};

// Only paid bookings can be linked: Confirmed ("upcoming") or Completed ("past")
const GROUPS = ["upcoming", "past"];
// ITN-27: every paid booking can be linked, so all pages are read (100 pages
// of 10 is only a guard against a runaway loop)
const MAX_PAGES = 100;

async function allPages<T extends { items: unknown[]; meta: { totalPages: number } }>(path: (page: number) => string): Promise<T["items"]> {
  const first = await api<T>(path(1));
  const items = [...first.items];
  for (let page = 2; page <= Math.min(first.meta.totalPages, MAX_PAGES); page++) items.push(...(await api<T>(path(page))).items);
  return items as T["items"];
}

/**
 * The bookings linked to a day, and ITN-27: link one of my confirmed hotel
 * reservations or flight bookings to it. Its price joins the budget
 * separately, in the platform currency, and is never converted.
 */
export function DayBookings({ itineraryId, dayId, bookings }: { itineraryId: string; dayId: string; bookings: BookingLink[] }) {
  const [adding, setAdding] = useState(false);
  return (
    <section>
      <h4 className={ui.label}>Bookings</h4>
      {bookings.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1.5 text-sm">
          {bookings.map((booking) => (
            <li key={booking.id} className="flex flex-wrap items-baseline gap-x-3 border-b border-dashed border-navy/20 pb-1.5">
              <span className={`${ui.badge} bg-navy text-cream-light`}>{booking.type}</span>
              <span className="font-semibold text-navy">{booking.label}</span>
              {booking.bookingReference && <span className="text-navy/60">{booking.bookingReference}</span>}
              <span className="ml-auto font-semibold text-navy">{money(booking.amount, booking.currency)}</span>
            </li>
          ))}
        </ul>
      )}
      <Toggle open={adding} label="Attach a booking" onOpen={() => setAdding(true)}>
        <LinkBookingForm itineraryId={itineraryId} dayId={dayId} linked={bookings.map((b) => b.bookingId)} onDone={() => setAdding(false)} />
      </Toggle>
    </section>
  );
}

function LinkBookingForm({ itineraryId, dayId, linked, onDone }: { itineraryId: string; dayId: string; linked: string[]; onDone: () => void }) {
  const id = useId();
  const { busy, error, setError, run } = useAction();
  const [options, setOptions] = useState<Option[] | null>(null);
  const [flightsMissing, setFlightsMissing] = useState(false);
  const [choice, setChoice] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const found: Option[] = [];
      let loadError: string | null = null;
      for (const group of GROUPS) {
        try {
          const hotels = await allPages<HotelList>((page) => `/hotel-bookings?group=${group}&page=${page}`);
          for (const b of hotels) {
            found.push({
              key: `hotel:${b.id}`,
              type: "hotel",
              bookingId: b.id,
              label: `${b.hotel.name}, from ${shortDate(b.checkInDate.slice(0, 10))} · ${money(b.totalPrice, b.currency ?? "EGP")}${b.bookingReference ? ` · ${b.bookingReference}` : ""}`,
            });
          }
        } catch {
          loadError = "Your hotel reservations could not be loaded.";
        }
        try {
          const flights = await allPages<FlightList>((page) => `/flight-bookings?group=${group}&page=${page}`);
          for (const b of flights) {
            found.push({
              key: `flight:${b.id}`,
              type: "flight",
              bookingId: b.id,
              label: `${b.route}, ${shortDate(b.departureLocal.date)} ${b.departureLocal.time} · ${money(b.totalPrice, b.currency)}${b.bookingReference ? ` · ${b.bookingReference}` : ""}`,
            });
          }
        } catch {
          if (!cancelled) setFlightsMissing(true);
        }
      }
      if (cancelled) return;
      setOptions(found.filter((o) => !linked.includes(o.bookingId)));
      if (loadError) setError(loadError);
    })();
    return () => {
      cancelled = true;
    };
    // Loaded once when the form opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const option = options?.find((o) => o.key === choice);
    if (!option) return setError("Choose a booking.");
    const done = await run(() => api(`/itineraries/${itineraryId}/bookings`, { method: "POST", body: { type: option.type, bookingId: option.bookingId, dayId } }));
    if (done.ok) onDone();
  }

  if (options === null) return <p className={ui.muted}>Loading your bookings…</p>;

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      {options.length === 0 ? (
        <p className={ui.muted}>You have no confirmed bookings left to attach. Only paid hotel reservations and flights can be attached.</p>
      ) : (
        <Field id={`${id}-booking`} label="Confirmed booking">
          <select id={`${id}-booking`} className={ui.input} value={choice} onChange={(e) => setChoice(e.target.value)}>
            <option value="" disabled>
              Choose a booking
            </option>
            {(["hotel", "flight"] as const).map((type) => {
              const ofType = options.filter((o) => o.type === type);
              return ofType.length > 0 ? (
                <optgroup key={type} label={type === "hotel" ? "Hotels" : "Flights"}>
                  {ofType.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
          </select>
        </Field>
      )}
      {flightsMissing && <p className="text-xs text-navy/60">Flight bookings could not be loaded, so only hotels are listed.</p>}
      <p className="text-xs text-navy/60">Its price is added to the budget separately, in the price you paid.</p>
      <Alert error={error} />
      <div className="flex items-center gap-4">
        {options.length > 0 && (
          <button type="submit" className={ui.button} disabled={busy || !choice}>
            {busy ? "Attaching…" : "Attach"}
          </button>
        )}
        <button type="button" className={ui.ghost} onClick={onDone} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}
