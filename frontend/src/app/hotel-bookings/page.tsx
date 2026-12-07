import Link from "next/link";
import { Suspense } from "react";

import { Pagination } from "@/features/blog/components/Pagination";
import type { BookingGroup, BookingList } from "@/features/hotel-bookings/types";
import { Loading } from "@/features/platform/components";
import { errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";
import type { SearchParams } from "@/features/platform/types";
import { ui } from "@/features/platform/ui";

const GROUPS: BookingGroup[] = ["upcoming", "past", "cancelled"];

export default function HotelBookingsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className={ui.page}>
      <h1 className={`${ui.title} mb-6`}>My hotel reservations</h1>
      <Suspense fallback={<Loading />}>
        <Bookings searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Bookings({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const group = GROUPS.find((g) => g === params.group) ?? "upcoming";
  const page = Math.max(1, Number(params.page) || 1);

  await requireUser(`/hotel-bookings?group=${group}`, ["user"]);

  let result: BookingList;
  try {
    result = await serverApi<BookingList>(`/hotel-bookings?group=${group}&page=${page}`);
  } catch (error) {
    return <p role="alert" className={ui.error}>{errorMessage(error)}</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Filter reservations" className="flex flex-wrap gap-2">
        {GROUPS.map((g) => (
          <Link key={g} href={`/hotel-bookings?group=${g}`} className={g === group ? ui.button : ui.secondary}>
            <span className="capitalize">{g}</span> ({result.counts[g]})
          </Link>
        ))}
      </nav>

      {result.items.length === 0 ? (
        <div className={ui.card}>
          <p className="mb-4">No {group} reservations.</p>
          <Link href="/hotels" className={ui.button}>Find a hotel</Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {result.items.map((booking) => (
            <li key={booking.id} className={ui.card}>
              <Link href={`/hotel-bookings/${booking.id}`} className={ui.subtitle}>
                {booking.hotel.name}
              </Link>
              <p className={ui.muted}>{booking.bookingReference} · {booking.status}</p>
              <p>{booking.checkInDate.slice(0, 10)} to {booking.checkOutDate.slice(0, 10)}</p>
              <p className={ui.muted}>
                Rooms: {booking.rooms.length} · Adults: {booking.guests.adults} · Children: {booking.guests.children}
              </p>
              <p className="font-semibold">{booking.totalPrice} {booking.currency}</p>
            </li>
          ))}
        </ul>
      )}

      <Pagination basePath="/hotel-bookings" params={{ group }} page={result.meta.page} totalPages={result.meta.totalPages} />
    </div>
  );
}