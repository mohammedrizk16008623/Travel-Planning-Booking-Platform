"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";

import { api } from "../../client";
import { longDate, money, plural } from "../../format";
import type { CityGroup, FavouritePage, HotelResult, HotelRooms, HotelSearch } from "../../types";
import { ui } from "../../ui";
import { useAction } from "../../useAction";
import { FavouriteButton } from "../FavouriteButton";
import { Alert, Field } from "./fields";

type Room = NonNullable<HotelRooms["availableRooms"]>[number];

/**
 * ITN-25: hotels free for one city group's dates (check-in on its first
 * day, check-out the day after its last), through the hotel search
 * (HTL-11). Picking rooms hands over to the hotel booking (HTL-16).
 */
export function HotelFinder({ itineraryId, group, cityName }: { itineraryId: string; group: CityGroup; cityName: string }) {
  const id = useId();
  const search = useAction();
  const [guests, setGuests] = useState("2");
  const [rooms, setRooms] = useState("1");
  const [result, setResult] = useState<HotelSearch | null>(null);
  const [page, setPage] = useState(1);
  // BON-02: which hotels I have saved, read from my favourites with each
  // search (null when they could not be read: then no save buttons)
  const [saved, setSaved] = useState<Set<string> | null>(null);

  async function find(to: number) {
    const query = new URLSearchParams({ dayId: group.dayIds[0], guests, rooms, page: String(to) });
    const done = await search.run(() => api<HotelSearch>(`/itineraries/${itineraryId}/hotels?${query}`), { refresh: false });
    if (done.ok) {
      setResult(done.value);
      setPage(to);
      setSaved(await savedHotels());
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void find(1);
  }

  const hotels = result?.hotels;
  return (
    <div className="mt-3 border-[1.5px] border-dashed border-magenta bg-cream-light/60 p-4">
      <p className="text-sm text-navy">
        Stays in <strong>{cityName}</strong>: check in {longDate(group.checkIn)}, check out {longDate(group.checkOut)}.
      </p>
      <form onSubmit={submit} className="mt-3 flex flex-wrap items-end gap-3">
        <Field id={`${id}-guests`} label="Guests" className="w-24">
          <input id={`${id}-guests`} type="number" min="1" className={ui.input} value={guests} onChange={(e) => setGuests(e.target.value)} />
        </Field>
        <Field id={`${id}-rooms`} label="Rooms" className="w-24">
          <input id={`${id}-rooms`} type="number" min="1" className={ui.input} value={rooms} onChange={(e) => setRooms(e.target.value)} />
        </Field>
        <button type="submit" className={ui.button} disabled={search.busy}>
          {search.busy ? "Searching…" : "Find hotels"}
        </button>
      </form>
      <Alert error={search.error} />

      {hotels && (
        <>
          {hotels.items.length === 0 ? (
            <p className="mt-4 text-sm text-navy/70">No hotel has enough free rooms for these dates.</p>
          ) : (
            <ul className="mt-4 flex flex-col gap-3">
              {hotels.items.map((hotel) => (
                <HotelRow
                  key={hotel._id}
                  hotel={hotel}
                  checkIn={group.checkIn}
                  checkOut={group.checkOut}
                  roomsWanted={Number(rooms) || 1}
                  saved={saved ? saved.has(hotel._id) : null}
                />
              ))}
            </ul>
          )}
          {hotels.meta.totalPages > 1 && (
            <div className="mt-3 flex items-center gap-4">
              <button type="button" className={ui.link} disabled={page <= 1 || search.busy} onClick={() => find(page - 1)}>
                ← Previous
              </button>
              <span className={ui.label}>
                Page {page} of {hotels.meta.totalPages}
              </span>
              <button type="button" className={ui.link} disabled={page >= hotels.meta.totalPages || search.busy} onClick={() => find(page + 1)}>
                Next →
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** The ids of my saved hotels, or null if my favourites cannot be read */
async function savedHotels(): Promise<Set<string> | null> {
  try {
    const ids = new Set<string>();
    for (let page = 1, pages = 1; page <= pages && page <= 50; page++) {
      const result = await api<FavouritePage>(`/favourites?type=hotel&page=${page}`);
      result.items.forEach((item) => ids.add(item.id));
      pages = result.meta.totalPages;
    }
    return ids;
  } catch {
    return null;
  }
}

function HotelRow({
  hotel,
  checkIn,
  checkOut,
  roomsWanted,
  saved,
}: {
  hotel: HotelResult;
  checkIn: string;
  checkOut: string;
  roomsWanted: number;
  saved: boolean | null;
}) {
  const load = useAction();
  const [rooms, setRooms] = useState<Room[] | null>(null);
  // GEN-05: the rooms come 10 at a time; the picks stay while paging
  const [roomPage, setRoomPage] = useState(1);
  const [roomPages, setRoomPages] = useState(1);
  const [picked, setPicked] = useState<string[]>([]);

  async function openRooms(page = 1) {
    const done = await load.run(
      () => api<HotelRooms>(`/hotels/${hotel._id}?${new URLSearchParams({ checkIn, checkOut, page: String(page) })}`),
      { refresh: false },
    );
    if (!done.ok) return;
    setRooms(done.value.availableRooms ?? []);
    setRoomPage(done.value.availableRoomsPagination?.page ?? page);
    setRoomPages(done.value.availableRoomsPagination?.totalPages ?? 1);
  }

  const toggle = (roomId: string) => setPicked((p) => (p.includes(roomId) ? p.filter((r) => r !== roomId) : [...p, roomId]));
  const bookHref = `/hotel-bookings/new?${new URLSearchParams({ hotelId: hotel._id, checkIn, checkOut, roomIds: picked.join(",") })}`;

  return (
    <li className="border-[1.5px] border-navy/25 bg-cream-light p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="font-display font-bold text-navy">
            {hotel.name} <span className="text-magenta">{"★".repeat(hotel.starClass ?? 0)}</span>
          </p>
          <p className="text-xs text-navy/60">{hotel.address}</p>
          {saved !== null && (
            <div className="mt-1">
              <FavouriteButton key={String(saved)} type="hotel" id={hotel._id} saved={saved} compact />
            </div>
          )}
        </div>
        <p className="text-right text-sm text-navy">
          from <strong>{money(hotel.cheapestRoomPricePerNight, hotel.currency)}</strong> a night
          <span className="block text-xs text-navy/60">
            {plural(hotel.availableRoomCount, "room")} free
            {hotel.averageRating != null && ` · rated ${hotel.averageRating.toFixed(1)}`}
          </span>
        </p>
      </div>
      {rooms === null ? (
        <button type="button" className={`${ui.link} mt-2`} onClick={() => openRooms()} disabled={load.busy}>
          {load.busy ? "Loading rooms…" : "Choose rooms"}
        </button>
      ) : (
        <fieldset className="mt-3">
          <legend className={ui.label}>Pick {plural(roomsWanted, "room")}</legend>
          <ul className="mt-2 flex flex-col gap-1.5 text-sm">
            {rooms.map((room) => (
              <li key={room.roomId}>
                <label className="flex cursor-pointer flex-wrap items-baseline gap-x-3">
                  <input type="checkbox" className="accent-magenta" checked={picked.includes(room.roomId)} onChange={() => toggle(room.roomId)} />
                  <span className="font-semibold text-navy">
                    Room {room.roomNumber} · {room.type}
                  </span>
                  <span className="text-navy/60">
                    {plural(room.beds, "bed")}, up to {room.maxOccupancy}
                  </span>
                  <span className="ml-auto font-semibold text-navy">{money(room.totalStayPrice, hotel.currency)}</span>
                </label>
              </li>
            ))}
          </ul>
          {roomPages > 1 && (
            <div className="mt-2 flex items-center justify-between gap-3 text-xs">
              <button type="button" className={ui.link} disabled={load.busy || roomPage <= 1} onClick={() => openRooms(roomPage - 1)}>
                ← Previous rooms
              </button>
              <span className="text-navy/60">
                Page {roomPage} of {roomPages}
              </span>
              <button type="button" className={ui.link} disabled={load.busy || roomPage >= roomPages} onClick={() => openRooms(roomPage + 1)}>
                More rooms →
              </button>
            </div>
          )}
          {picked.length > 0 ? (
            <Link href={bookHref} className={`${ui.button} mt-3`}>
              Book {plural(picked.length, "room")}
            </Link>
          ) : (
            <p className="mt-2 text-xs text-navy/60">Tick the rooms you want, then book them.</p>
          )}
        </fieldset>
      )}
      <Alert error={load.error} />
    </li>
  );
}
