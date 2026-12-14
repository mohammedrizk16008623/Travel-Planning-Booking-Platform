"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { money } from "@/features/hotels/format";
import { contrailUi as ui } from "@/features/platform/contrail-ui";

import type { BookableRoom } from "./types";

type Guests = { adults: number; ages: string };

function parseAges(text: string): number[] | null {
  const parts = text.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.some((p) => !/^\d+$/.test(p) || Number(p) > 17)) return null;
  return parts.map(Number);
}

/** One adult in every room, then the rest of the party wherever there is space. */
function seat(rooms: BookableRoom[], guests: number): Guests[] {
  let left = Math.max(0, guests - rooms.length);
  return rooms.map((room) => {
    const extra = Math.min(left, room.maxOccupancy - 1);
    left -= extra;
    return { adults: 1 + extra, ages: "" };
  });
}

function roomError(room: BookableRoom, guests: Guests): string | null {
  const ages = parseAges(guests.ages);
  if (!ages) return "Enter ages from 0 to 17, separated by commas.";
  if (!Number.isInteger(guests.adults) || guests.adults < 0) return "Enter a valid number of adults.";
  const total = guests.adults + ages.length;
  if (total < 1) return "This room needs at least one guest.";
  if (total > room.maxOccupancy) return `This room allows at most ${room.maxOccupancy} guests.`;
  return null;
}

export function BookingForm(props: {
  hotelId: string;
  checkIn: string;
  checkOut: string;
  currency: string;
  policyUpdatedAt: string;
  rooms: BookableRoom[];
  /** How many guests were searched for: spread over the rooms to start with */
  guests: number;
}) {
  const router = useRouter();
  const [guests, setGuests] = useState<Guests[]>(() => seat(props.rooms, props.guests));
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const total = props.rooms.reduce((sum, room) => sum + room.totalStayPrice, 0);
  const noAdult = guests.every((g) => !g.adults);
  const invalid = noAdult || props.rooms.some((room, i) => roomError(room, guests[i]) !== null);

  function update(index: number, change: Partial<Guests>) {
    setGuests((current) => current.map((g, i) => (i === index ? { ...g, ...change } : g)));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const booking = await api<{ id: string }>("/hotel-bookings", {
        method: "POST",
        body: {
          hotelId: props.hotelId,
          checkIn: props.checkIn,
          checkOut: props.checkOut,
          rooms: props.rooms.map((room, i) => ({
            roomId: room.roomId,
            adults: guests[i].adults,
            childrenAges: parseAges(guests[i].ages) ?? [],
          })),
          acceptPolicies: true,
          policyUpdatedAt: props.policyUpdatedAt,
        },
      });
      router.push(`/checkout/hotel/${booking.id}/policies`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {props.rooms.map((room, i) => (
        <fieldset key={room.roomId} className={ui.card}>
          <legend className="font-semibold">Room {room.roomNumber} ({room.type})</legend>
          <p className={ui.muted}>
            Up to {room.maxOccupancy} guests · {money(room.pricePerNight, props.currency)} per night
          </p>
          <label className={`${ui.label} mt-3`}>
            Adults
            <input
              type="number"
              min={0}
              max={room.maxOccupancy}
              className={ui.input}
              value={guests[i].adults}
              onChange={(e) => update(i, { adults: Number(e.target.value) })}
            />
          </label>
          <label className={`${ui.label} mt-3`}>
            Children&apos;s ages (for example 4, 9)
            <input
              type="text"
              className={ui.input}
              value={guests[i].ages}
              onChange={(e) => update(i, { ages: e.target.value })}
            />
          </label>
          {roomError(room, guests[i]) && (
            <p role="alert" className={`${ui.error} mt-3`}>{roomError(room, guests[i])}</p>
          )}
        </fieldset>
      ))}

      <p className="text-lg font-semibold">Total: {money(total, props.currency)}</p>

      <label className="flex gap-2">
        <input type="checkbox" className="mt-1 size-4 accent-navy" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
        I accept the hotel policy shown above.
      </label>

      {noAdult && <p role="alert" className={ui.error}>At least one adult is required.</p>}
      {error && <p role="alert" className={ui.error}>{error}</p>}

      <button type="submit" className={ui.button} disabled={busy || !accepted || invalid}>
        {busy ? "Holding your rooms…" : "Hold rooms and continue"}
      </button>
    </form>
  );
}