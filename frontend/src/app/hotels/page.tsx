import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { first, isoDay, money } from "@/features/hotels/format";
import { loadPlaces } from "@/features/hotels/places";
import { Loading, Pagination, Stars } from "@/features/hotels/states";
import type { HotelSearchResult, Paged } from "@/features/hotels/types";
import { pageFromQuery } from "@/features/platform/pagination";
import { errorMessage } from "@/features/platform/errors";
import { serverApi } from "@/features/platform/server";
import type { SearchParams } from "@/features/platform/types";
import { ui } from "@/features/hotels/ui";

export const metadata: Metadata = {
  title: "Search hotels | Travel Platform",
  description: "Find hotels with free rooms for your dates, guests and budget.",
};

type Query = {
  where: string;
  checkIn: string;
  checkOut: string;
  guests: string;
  rooms: string;
  minPrice: string;
  maxPrice: string;
  minRating: string;
  sort: string;
  page: number;
};

const SORTS = [
  ["", "Best match"],
  ["price:asc", "Price: low to high"],
  ["price:desc", "Price: high to low"],
  ["rating:desc", "Rating: high to low"],
  ["rating:asc", "Rating: low to high"],
] as const;

function readQuery(params: Record<string, string | string[] | undefined>): Query {
  return {
    where: first(params.where),
    checkIn: first(params.checkIn),
    checkOut: first(params.checkOut),
    guests: first(params.guests) || "1",
    rooms: first(params.rooms) || "1",
    minPrice: first(params.minPrice),
    maxPrice: first(params.maxPrice),
    minRating: first(params.minRating),
    sort: SORTS.some(([value]) => value === first(params.sort)) ? first(params.sort) : "",
    page: pageFromQuery(params.page),
  };
}

export default function HotelSearchPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <main className={ui.page}>
        <p className={ui.kicker}>Hotels</p>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <h1 className={ui.title}>Find a place to stay</h1>
          <Link href="/hotel-bookings" className={ui.ghost}>My reservations</Link>
        </div>
        <Suspense fallback={<Loading />}>
          <Search searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

async function Search({ searchParams }: { searchParams: SearchParams }) {
  await connection(); // "today" must be read at request time
  const query = readQuery(await searchParams);
  const today = isoDay(0);
  let places: Places;
  try {
    places = await loadPlaces();
  } catch (error) {
    return <p role="alert" className={ui.error}>{errorMessage(error)}</p>;
  }
  return (
    <div className="grid gap-6 lg:grid-cols-[24rem_1fr]">
      <SearchForm query={query} today={today} places={places} />
      <section aria-labelledby="results-title" aria-live="polite">
        <h2 id="results-title" className="sr-only">Results</h2>
        <Results query={query} today={today} places={places} />
      </section>
    </div>
  );
}

type Places = Awaited<ReturnType<typeof loadPlaces>>;

function SearchForm({ query, today, places }: { query: Query; today: string; places: Places }) {
  return (
    <form action="/hotels" method="get" className={`${ui.card} flex flex-col gap-4 self-start`}>
      <label className={ui.label}>
        Destination
        <select name="where" required defaultValue={query.where} className={ui.input}>
          <option value="" disabled>Choose a city or country</option>
          <optgroup label="Cities">
            {places.cities.map((c) => <option key={c.id} value={`city:${c.id}`}>{c.name}, {c.country}</option>)}
          </optgroup>
          <optgroup label="Countries">
            {places.countries.map((c) => <option key={c.code} value={`country:${c.code}`}>{c.name} (all cities)</option>)}
          </optgroup>
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={ui.label}>
          Check-in
          <input type="date" name="checkIn" required min={today} defaultValue={query.checkIn || isoDay(7)} className={ui.input} />
        </label>
        <label className={ui.label}>
          Check-out
          <input type="date" name="checkOut" required min={today} defaultValue={query.checkOut || isoDay(9)} className={ui.input} />
        </label>
        <label className={ui.label}>
          Guests
          <input type="number" name="guests" required min={1} max={50} defaultValue={query.guests} className={ui.input} />
        </label>
        <label className={ui.label}>
          Rooms
          <input type="number" name="rooms" required min={1} max={10} defaultValue={query.rooms} className={ui.input} />
        </label>
      </div>
      <fieldset className="grid grid-cols-2 gap-3 border-t border-navy/20 pt-4">
        <legend className={`${ui.label} mb-2`}>Price per night</legend>
        <label className={ui.label}>
          Min
          <input type="number" name="minPrice" min={0} step="any" defaultValue={query.minPrice} className={ui.input} />
        </label>
        <label className={ui.label}>
          Max
          <input type="number" name="maxPrice" min={0} step="any" defaultValue={query.maxPrice} className={ui.input} />
        </label>
      </fieldset>
      <label className={ui.label}>
        Minimum rating
        <select name="minRating" defaultValue={query.minRating} className={ui.input}>
          <option value="">Any (includes unrated)</option>
          {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}+ stars</option>)}
        </select>
      </label>
      <label className={ui.label}>
        Sort by
        <select name="sort" defaultValue={query.sort} className={ui.input}>
          {SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <button type="submit" className={ui.primary}><span>Search hotels</span></button>
    </form>
  );
}

/** Problems the browser cannot catch on its own; the backend checks them again. */
function formProblem(query: Query, today: string): string | null {
  if (!query.checkIn || !query.checkOut) return "Choose your check-in and check-out dates.";
  if (query.checkIn < today) return "Check-in cannot be in the past.";
  if (query.checkOut <= query.checkIn) return "Check-out must be after check-in.";
  if (query.minPrice && query.maxPrice && Number(query.minPrice) > Number(query.maxPrice)) {
    return "The minimum price cannot be higher than the maximum price.";
  }
  return null;
}

async function Results({ query, today, places }: { query: Query; today: string; places: Places }) {
  if (!query.where) {
    return (
      <div className={ui.card}>
        <p className={ui.subtitle}>Where are you going?</p>
        <p className={`${ui.muted} mt-2`}>Choose a destination and your dates to see hotels with free rooms for the whole stay.</p>
      </div>
    );
  }
  const problem = formProblem(query, today);
  if (problem) return <p role="alert" className={ui.error}>{problem}</p>;

  const [kind, value] = query.where.split(":");
  const api = new URLSearchParams({
    checkIn: query.checkIn,
    checkOut: query.checkOut,
    guests: query.guests,
    rooms: query.rooms,
    page: String(query.page),
  });
  api.set(kind === "country" ? "countryCode" : "cityId", value ?? "");
  if (query.minPrice) api.set("minPrice", query.minPrice);
  if (query.maxPrice) api.set("maxPrice", query.maxPrice);
  if (query.minRating) api.set("minRating", query.minRating);
  if (query.sort) {
    const [sortBy, sortOrder] = query.sort.split(":");
    api.set("sortBy", sortBy);
    api.set("sortOrder", sortOrder);
  }

  let result: Paged<HotelSearchResult>;
  try {
    result = await serverApi<Paged<HotelSearchResult>>(`/hotels/search?${api}`);
  } catch (error) {
    return <p role="alert" className={ui.error}>{errorMessage(error)}</p>;
  }

  if (result.items.length === 0) {
    return (
      <div className={ui.card}>
        <p className={ui.subtitle}>No hotels match your search</p>
        <p className={`${ui.muted} mt-2`}>Try other dates, fewer guests per room, or remove a price or rating filter.</p>
      </div>
    );
  }

  const stay = new URLSearchParams({ checkIn: query.checkIn, checkOut: query.checkOut, guests: query.guests, rooms: query.rooms });
  const { page: _page, ...keep } = query;
  void _page;

  return (
    <div className="flex flex-col gap-4">
      <p className={ui.muted}>
        {result.meta.totalItems} {result.meta.totalItems === 1 ? "hotel" : "hotels"} with free rooms ·{" "}
        {result.items[0].nights} {result.items[0].nights === 1 ? "night" : "nights"}
      </p>
      {result.items.map((hotel) => (
        <article key={hotel._id} className={`${ui.lift} grid gap-4 sm:grid-cols-[12rem_1fr]`}>
          {hotel.photos[0] ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={hotel.photos[0]} alt={`${hotel.name}`} className="h-40 w-full border-[1.5px] border-navy object-cover sm:h-full" />
          ) : (
            <div className={`${ui.placeholder} h-40 sm:h-full`}>No photo yet</div>
          )}
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className={ui.subtitle}>
                  <Link href={`/hotels/${hotel._id}?${stay}`} className="hover:text-magenta">{hotel.name}</Link>
                </h3>
                <Stars count={hotel.starClass} />
                <p className={ui.muted}>{places.city(hotel.cityId)}, {places.country(hotel.countryCode)}</p>
              </div>
              <div className="sm:text-right">
                <p className={ui.label}>From</p>
                <p className="font-display text-2xl font-extrabold italic tracking-[-0.03em]">{money(hotel.cheapestRoomPricePerNight, hotel.currency)}</p>
                <p className={ui.muted}>per night</p>
              </div>
            </div>
            <p className="text-sm">
              {hotel.averageRating !== null && hotel.ratingsCount > 0
                ? <>Rated <strong>{hotel.averageRating.toFixed(1)}</strong>/5 from {hotel.ratingsCount} {hotel.ratingsCount === 1 ? "review" : "reviews"}</>
                : "Not rated yet"}
              {" · "}{hotel.availableRoomCount} free {hotel.availableRoomCount === 1 ? "room" : "rooms"}
            </p>
            {hotel.amenities.length > 0 && <p className={ui.muted}>{hotel.amenities.slice(0, 5).join(" · ")}</p>}
            <div>
              <Link href={`/hotels/${hotel._id}?${stay}`} className={ui.button}>See rooms<span className="sr-only"> at {hotel.name}</span></Link>
            </div>
          </div>
        </article>
      ))}
      <Pagination path="/hotels" params={keep} page={result.meta.page} totalPages={result.meta.totalPages} />
    </div>
  );
}
