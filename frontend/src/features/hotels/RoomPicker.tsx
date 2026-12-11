"use client";

import { useState } from "react";

import { ui } from "./ui";

import { money } from "./format";
import type { AvailableRoom } from "./types";

/**
 * HTL-15: choose one or more free rooms for the searched dates. Submitting
 * opens the booking form (HTL-16) with the chosen rooms.
 */
export function RoomPicker({ hotelId, checkIn, checkOut, guests, rooms, currency }: {
  hotelId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  rooms: AvailableRoom[];
  currency: string;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const chosen = rooms.filter((room) => selected.includes(room.roomId));
  const capacity = chosen.reduce((sum, room) => sum + room.maxOccupancy, 0);
  const total = chosen.reduce((sum, room) => sum + room.totalStayPrice, 0);
  const tooSmall = chosen.length > 0 && guests > capacity;

  function toggle(id: string) {
    setSelected((current) => current.includes(id) ? current.filter((x) => x !== id) : [...current, id]);
  }

  return (
    <form action="/hotel-bookings/new" method="get" className="flex flex-col gap-4">
      <input type="hidden" name="hotelId" value={hotelId} />
      <input type="hidden" name="checkIn" value={checkIn} />
      <input type="hidden" name="checkOut" value={checkOut} />
      <input type="hidden" name="roomIds" value={selected.join(",")} />
      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">Rooms free for your dates</legend>
        {rooms.map((room) => {
          const on = selected.includes(room.roomId);
          return (
            <label
              key={room.roomId}
              className={`panel flex cursor-pointer flex-wrap items-center gap-x-5 gap-y-2 p-4 ${on ? "shadow-[0.35rem_0.35rem_0_var(--color-magenta)]" : ""}`}
            >
              <input type="checkbox" className="size-5 accent-navy" checked={on} onChange={() => toggle(room.roomId)} />
              <span className="min-w-40 flex-1">
                <span className="block font-display text-lg font-extrabold italic tracking-[-0.02em]">{room.type} room {room.roomNumber}</span>
                <span className={ui.muted}>
                  {room.beds} {room.beds === 1 ? "bed" : "beds"} · sleeps {room.maxOccupancy} · {money(room.pricePerNight, currency)} per night
                </span>
              </span>
              <span className="text-right">
                <span className="block font-display text-lg font-extrabold italic">{money(room.totalStayPrice, currency)}</span>
                <span className={ui.label}>{room.nights} {room.nights === 1 ? "night" : "nights"}</span>
              </span>
            </label>
          );
        })}
      </fieldset>
      <div className={`${ui.card} flex flex-wrap items-center justify-between gap-4`}>
        <div aria-live="polite">
          {chosen.length === 0
            ? <p className={ui.muted}>Select at least one room to continue.</p>
            : <p><strong>{chosen.length}</strong> {chosen.length === 1 ? "room" : "rooms"} for up to {capacity} guests · <strong>{money(total, currency)}</strong></p>}
          {tooSmall && <p className={`${ui.note} mt-2`}>These rooms sleep {capacity}, but you searched for {guests} guests.</p>}
        </div>
        <button type="submit" className={ui.primary} disabled={chosen.length === 0}><span>Continue to booking</span></button>
      </div>
    </form>
  );
}
