"use client";

import { useState } from "react";

import { ui } from "./ui";

import { money } from "./format";
import { Pagination } from "./states";
import type { AvailableRoom } from "./types";

/**
 * HTL-15: choose one or more free rooms for the searched dates. Submitting
 * opens the booking form (HTL-16) with the chosen rooms. The choice is kept
 * while paging through the rooms: it travels in the address (`picked`), so
 * the pager links and a reload keep it too.
 */
export function RoomPicker({ hotelId, checkIn, checkOut, guests, roomsWanted, rooms, currency, picked, page, totalPages }: {
  hotelId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  roomsWanted: number;
  rooms: AvailableRoom[];
  currency: string;
  /** Room ids chosen so far, on any page (from the address) */
  picked: string[];
  page: number;
  totalPages: number;
}) {
  const [selected, setSelected] = useState<string[]>(picked);
  // Rooms seen on any page so far, for the running total
  const [known, setKnown] = useState<Record<string, AvailableRoom>>(() => byId(rooms));
  const [seen, setSeen] = useState(rooms);
  if (seen !== rooms) {
    setSeen(rooms);
    setKnown((list) => ({ ...list, ...byId(rooms) }));
  }

  const chosen = selected.map((id) => known[id]).filter((room): room is AvailableRoom => Boolean(room));
  const elsewhere = selected.length - chosen.length;
  const capacity = chosen.reduce((sum, room) => sum + room.maxOccupancy, 0);
  const total = chosen.reduce((sum, room) => sum + room.totalStayPrice, 0);
  const tooSmall = chosen.length > 0 && elsewhere === 0 && guests > capacity;

  function toggle(id: string) {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    setSelected(next);
    // Keep the address in step, without a new request, so a reload keeps the choice
    const url = new URL(window.location.href);
    if (next.length) url.searchParams.set("picked", next.join(","));
    else url.searchParams.delete("picked");
    window.history.replaceState(window.history.state, "", url);
  }

  return (
    <>
      <form action="/hotel-bookings/new" method="get" className="flex flex-col gap-4">
        <input type="hidden" name="hotelId" value={hotelId} />
        <input type="hidden" name="checkIn" value={checkIn} />
        <input type="hidden" name="checkOut" value={checkOut} />
        <input type="hidden" name="guests" value={guests} />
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
            {selected.length === 0 ? (
              <p className={ui.muted}>Select at least one room to continue.</p>
            ) : (
              <p>
                <strong>{selected.length}</strong> {selected.length === 1 ? "room" : "rooms"}
                {elsewhere > 0 ? (
                  <> ({elsewhere} picked on another page; the booking form shows the full price)</>
                ) : (
                  <> for up to {capacity} guests · <strong>{money(total, currency)}</strong></>
                )}
              </p>
            )}
            {tooSmall && <p className={`${ui.note} mt-2`}>These rooms sleep {capacity}, but you searched for {guests} guests.</p>}
            {totalPages > 1 && selected.length > 0 && <p className={`${ui.muted} mt-1`}>Your choice stays as you look through the other pages.</p>}
          </div>
          <button type="submit" className={ui.primary} disabled={selected.length === 0}><span>Continue to booking</span></button>
        </div>
      </form>
      <Pagination
        path={`/hotels/${hotelId}`}
        params={{ checkIn, checkOut, guests: String(guests), rooms: String(roomsWanted), picked: selected.join(",") || undefined }}
        page={page}
        totalPages={totalPages}
        pageParam="roomPage"
        scroll={false}
      />
    </>
  );
}

function byId(rooms: AvailableRoom[]): Record<string, AvailableRoom> {
  return Object.fromEntries(rooms.map((room) => [room.roomId, room]));
}
