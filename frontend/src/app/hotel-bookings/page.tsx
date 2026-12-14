import Link from "next/link";
import { Suspense } from "react";

import { Pagination } from "@/features/blog/components/Pagination";
import { nights, people, StatusBadge } from "@/features/hotel-bookings/parts";
import type { BookingGroup, BookingList } from "@/features/hotel-bookings/types";
import { money, shortDate } from "@/features/hotels/format";
import { loadPlaces } from "@/features/hotels/places";
import { ui } from "@/features/hotels/ui";
import { Loading } from "@/features/platform/components";
import { errorMessage } from "@/features/platform/errors";
import { pageFromQuery } from "@/features/platform/pagination";
import { requireUser, serverApi } from "@/features/platform/server";
import type { SearchParams } from "@/features/platform/types";

export const metadata = { title: "My stays" };

const GROUPS: { id: BookingGroup; label: string; empty: string }[] = [
  { id: "upcoming", label: "Upcoming", empty: "No stays coming up. Find a hotel and it will wait for you here." },
  { id: "pending", label: "Unpaid", empty: "Nothing waiting for payment. Rooms are held for 10 minutes while you pay." },
  { id: "past", label: "Past", empty: "Stays you have finished show here, ready for a review." },
  { id: "cancelled", label: "Cancelled", empty: "Nothing cancelled. Cancelled stays and their refunds show here." },
];

/** HTL-20: my hotel reservations, grouped, 10 per page (GEN-05). */
export default function HotelBookingsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className={ui.page}>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <h1 className={ui.title}>My hotel reservations</h1>
        <Link href="/hotels" className={ui.primary}><span>Find a hotel</span></Link>
      </div>
      <Suspense fallback={<Loading />}>
        <Bookings searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Bookings({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const { id: group, empty } = GROUPS.find((g) => g.id === params.group) ?? GROUPS[0];
  const page = pageFromQuery(params.page);

  await requireUser(`/hotel-bookings?group=${group}`, ["user"]);

  let result: BookingList;
  let city = (id: string) => id;
  try {
    const [list, places] = await Promise.all([
      serverApi<BookingList>(`/hotel-bookings?group=${group}&page=${page}`),
      loadPlaces(),
    ]);
    result = list;
    city = places.city;
  } catch (error) {
    return <p role="alert" className={ui.error}>{errorMessage(error)}</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Filter reservations" className="flex flex-wrap gap-2">
        {GROUPS.map((g) => (
          <Link key={g.id} href={`/hotel-bookings?group=${g.id}`} aria-current={g.id === group ? "page" : undefined}
            className={g.id === group ? ui.active : ui.secondary}>
            {g.label} <span className="tabular-nums opacity-75">{result.counts[g.id]}</span>
          </Link>
        ))}
      </nav>

      {result.items.length === 0 ? (
        <p className={`${ui.card} ${ui.muted}`}>{empty}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {result.items.map((booking) => (
            <li key={booking.id}>
              <Link href={`/hotel-bookings/${booking.id}`} className={`${ui.lift} grid gap-x-8 gap-y-3 sm:grid-cols-[1fr_auto]`}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h2 className={ui.subtitle}>{booking.hotel.name}</h2>
                    <StatusBadge status={booking.status} />
                  </div>
                  <p className="mt-1 font-semibold">
                    {shortDate(booking.checkInDate)} to {shortDate(booking.checkOutDate)}
                    <span className="font-normal text-navy/70"> ({nights(booking.nights)})</span>
                  </p>
                  <p className={ui.muted}>
                    {city(booking.hotel.cityId)}. Room {booking.rooms.map((room) => room.roomNumber).join(", ")} for{" "}
                    {people(booking.guests.adults, booking.guests.children)}
                  </p>
                </div>
                <div className="flex items-baseline justify-between gap-4 sm:flex-col sm:items-end sm:justify-start sm:gap-1">
                  <p className="font-display text-xl font-extrabold italic tracking-[-0.02em]">{money(booking.totalPrice, booking.currency ?? "EGP")}</p>
                  <p className={ui.muted}>{booking.bookingReference ?? "No reference yet"}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Pagination basePath="/hotel-bookings" params={{ group }} page={result.meta.page} totalPages={result.meta.totalPages} />
    </div>
  );
}
