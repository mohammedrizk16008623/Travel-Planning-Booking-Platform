"use client";

import { useState } from "react";

import { ui } from "@/features/platform/ui";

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
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className={ui.table}>
          <caption className="sr-only">Rooms free for your dates</caption>
          <thead>
            <tr>
              <th className={ui.th} scope="col"><span className="sr-only">Select</span></th>
              <th className={ui.th} scope="col">Room</th>
              <th className={ui.th} scope="col">Beds</th>
              <th className={ui.th} scope="col">Sleeps</th>
              <th className={ui.th} scope="col">Per night</th>
              <th className={ui.th} scope="col">Total stay</th>
            </tr>
          </thead>
          <tbody>
            {rooms.map((room) => (
              <tr key={room.roomId} className={selected.includes(room.roomId) ? "bg-sky-50" : undefined}>
                <td className={ui.td}>
                  <input
                    id={`room-${room.roomId}`}
                    type="checkbox"
                    className="size-5"
                    checked={selected.includes(room.roomId)}
                    onChange={() => toggle(room.roomId)}
                  />
                </td>
                <td className={ui.td}>
                  <label htmlFor={`room-${room.roomId}`} className="font-semibold">{room.type} room {room.roomNumber}</label>
                </td>
                <td className={ui.td}>{room.beds}</td>
                <td className={ui.td}>{room.maxOccupancy} {room.maxOccupancy === 1 ? "guest" : "guests"}</td>
                <td className={ui.td}>{money(room.pricePerNight, currency)}</td>
                <td className={ui.td}>
                  {money(room.totalStayPrice, currency)}
                  <span className="block text-xs text-slate-500">{room.nights} {room.nights === 1 ? "night" : "nights"}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={`${ui.card} flex flex-wrap items-center justify-between gap-4`}>
        <div aria-live="polite">
          {chosen.length === 0
            ? <p className={ui.muted}>Select at least one room to continue.</p>
            : <p><strong>{chosen.length}</strong> {chosen.length === 1 ? "room" : "rooms"} for up to {capacity} guests · <strong>{money(total, currency)}</strong></p>}
          {tooSmall && <p className="mt-1 text-sm text-amber-800">These rooms sleep {capacity}, but you searched for {guests} guests.</p>}
        </div>
        <button type="submit" className={ui.button} disabled={chosen.length === 0}>Continue to booking</button>
      </div>
    </form>
  );
}
