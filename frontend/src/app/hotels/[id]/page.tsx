import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { Pagination } from "@/features/blog/components/Pagination";
import { cityName, countryName, first, isoDay, stars } from "@/features/hotels/format";
import { RoomPicker } from "@/features/hotels/RoomPicker";
import type { HotelDetails } from "@/features/hotels/types";
import { Loading, PlatformFrame } from "@/features/platform/components";
import { ApiError, errorMessage } from "@/features/platform/errors";
import { serverApi } from "@/features/platform/server";
import type { SearchParams } from "@/features/platform/types";
import { ui } from "@/features/platform/ui";

export const metadata: Metadata = { title: "Hotel details | Travel Platform" };

type Params = Promise<{ id: string }>;

export default function HotelPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <PlatformFrame>
      <main className={ui.page}>
        <Link href="/hotels" className="mb-6 inline-block text-sm font-semibold text-sky-800 hover:underline">← Back to hotel search</Link>
        <Suspense fallback={<Loading />}>
          <Hotel params={params} searchParams={searchParams} />
        </Suspense>
      </main>
    </PlatformFrame>
  );
}

async function Hotel({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  await connection(); // "today" must be read at request time
  const { id } = await params;
  const search = await searchParams;
  const today = isoDay(0);
  const checkIn = first(search.checkIn);
  const checkOut = first(search.checkOut);
  const guests = Math.max(1, Number(first(search.guests)) || 1);
  const rooms = Math.max(1, Number(first(search.rooms)) || 1);
  const roomPage = Math.max(1, Number(first(search.roomPage)) || 1);

  let datesProblem: string | null = null;
  if (checkIn || checkOut) {
    if (!checkIn || !checkOut) datesProblem = "Choose both a check-in and a check-out date.";
    else if (checkIn < today) datesProblem = "Check-in cannot be in the past.";
    else if (checkOut <= checkIn) datesProblem = "Check-out must be after check-in.";
  }
  const withDates = Boolean(checkIn && checkOut && !datesProblem);

  let hotel: HotelDetails;
  let roomsError: string | null = null;
  try {
    const query = withDates ? `?${new URLSearchParams({ checkIn, checkOut, page: String(roomPage) })}` : "";
    try {
      hotel = await serverApi<HotelDetails>(`/hotels/${encodeURIComponent(id)}${query}`);
    } catch (error) {
      // A date problem only the backend can see: still show the hotel.
      if (!withDates || !(error instanceof ApiError) || error.status !== 400) throw error;
      roomsError = error.message;
      hotel = await serverApi<HotelDetails>(`/hotels/${encodeURIComponent(id)}`);
    }
  } catch (error) {
    const notFound = error instanceof ApiError && (error.status === 404 || error.status === 400);
    return (
      <div className={ui.card}>
        <h1 className={ui.subtitle}>{notFound ? "Hotel not found" : "We could not load this hotel"}</h1>
        <p className={`${ui.muted} mt-2`}>{notFound ? "This hotel does not exist or is not taking bookings right now." : errorMessage(error)}</p>
        <Link href="/hotels" className={`${ui.button} mt-4`}>Search hotels</Link>
      </div>
    );
  }

  const policy = hotel.policy;
  const tiers = [...(policy?.cancellationTiers ?? [])].sort((a, b) => b.daysBeforeCheckIn - a.daysBeforeCheckIn);

  return (
    <article className="flex flex-col gap-8">
      <header>
        <p className="text-amber-600" aria-label={`${hotel.starClass}-star hotel`}>{stars(hotel.starClass)}</p>
        <h1 className={ui.title}>{hotel.name}</h1>
        <p className="mt-2 text-slate-600">{hotel.address} · {cityName(hotel.cityId)}, {countryName(hotel.countryCode)}</p>
        <p className="mt-2 text-sm">
          {hotel.averageRating !== null && hotel.ratingsCount > 0
            ? <>Rated <strong>{hotel.averageRating.toFixed(1)}</strong>/5 from {hotel.ratingsCount} {hotel.ratingsCount === 1 ? "review" : "reviews"} · </>
            : "Not rated yet · "}
          <Link href={`/hotels/${hotel._id}/reviews`} className="font-semibold text-sky-800 hover:underline">Read guest reviews</Link>
        </p>
      </header>

      {hotel.photos.length > 0 && (
        <section aria-label="Photos" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {hotel.photos.map((url, index) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={url} src={url} alt={`${hotel.name}, photo ${index + 1}`} className={`h-56 w-full rounded-2xl object-cover ${index === 0 ? "sm:col-span-2 lg:row-span-2 lg:h-full" : ""}`} />
          ))}
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <section className={ui.card} aria-labelledby="about">
          <h2 id="about" className={ui.subtitle}>About this hotel</h2>
          <p className="mt-3 whitespace-pre-line leading-7 text-slate-700">{hotel.description}</p>
          {hotel.amenities.length > 0 && (
            <>
              <h3 className="mt-6 font-semibold">Amenities</h3>
              <ul className="mt-2 flex flex-wrap gap-2">
                {hotel.amenities.map((a) => <li key={a} className="rounded-full bg-slate-100 px-3 py-1 text-sm">{a}</li>)}
              </ul>
            </>
          )}
        </section>
        <aside className={ui.card} aria-labelledby="policies">
          <h2 id="policies" className={ui.subtitle}>Policies</h2>
          <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
            <dt className="text-slate-600">Check-in</dt><dd className="font-semibold">from {policy?.checkInTime ?? "14:00"}</dd>
            <dt className="text-slate-600">Check-out</dt><dd className="font-semibold">until {policy?.checkOutTime ?? "11:00"}</dd>
          </dl>
          <h3 className="mt-5 font-semibold">Cancellation</h3>
          {tiers.length === 0 ? (
            <p className={ui.muted}>This hotel has not published cancellation tiers yet.</p>
          ) : (
            <ul className="mt-2 space-y-1 text-sm">
              {tiers.map((tier) => (
                <li key={tier.daysBeforeCheckIn}>
                  {tier.daysBeforeCheckIn === 0 ? "Before check-in day" : `${tier.daysBeforeCheckIn}+ days before check-in`}: <strong>{tier.refundPercentage}% refund</strong>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>

      <section aria-labelledby="rooms" className="flex flex-col gap-4">
        <h2 id="rooms" className={ui.subtitle}>Available rooms</h2>
        <form method="get" className={`${ui.card} grid gap-3 sm:grid-cols-[1fr_1fr_8rem_8rem_auto] sm:items-end`}>
          <label className={ui.label}>Check-in<input type="date" name="checkIn" required min={today} defaultValue={checkIn || isoDay(7)} className={ui.input} /></label>
          <label className={ui.label}>Check-out<input type="date" name="checkOut" required min={today} defaultValue={checkOut || isoDay(9)} className={ui.input} /></label>
          <label className={ui.label}>Guests<input type="number" name="guests" min={1} max={50} defaultValue={guests} className={ui.input} /></label>
          <label className={ui.label}>Rooms<input type="number" name="rooms" min={1} max={20} defaultValue={rooms} className={ui.input} /></label>
          <button type="submit" className={ui.button}>Check availability</button>
        </form>
        {datesProblem && <p role="alert" className={ui.error}>{datesProblem}</p>}
        {roomsError && <p role="alert" className={ui.error}>{roomsError}</p>}
        {!withDates && !datesProblem && <p className={ui.muted}>Choose your dates to see which rooms are free for the whole stay.</p>}
        {withDates && hotel.availableRooms && (
          hotel.availableRooms.length === 0 ? (
            <div className={ui.card}>
              <p className="font-semibold">No rooms are free for these dates.</p>
              <p className={`${ui.muted} mt-1`}>Try different dates or <Link href="/hotels" className="text-sky-800 underline">search other hotels</Link>.</p>
            </div>
          ) : (
            <>
              <RoomPicker
                key={`${checkIn}-${checkOut}-${roomPage}`}
                hotelId={hotel._id}
                checkIn={checkIn}
                checkOut={checkOut}
                guests={guests}
                rooms={hotel.availableRooms}
                currency={hotel.currency}
              />
              <Pagination
                basePath={`/hotels/${hotel._id}`}
                params={{ checkIn, checkOut, guests: String(guests), rooms: String(rooms) }}
                page={hotel.availableRoomsPagination?.page ?? 1}
                totalPages={hotel.availableRoomsPagination?.totalPages ?? 1}
                pageParam="roomPage"
              />
            </>
          )
        )}
      </section>
    </article>
  );
}
