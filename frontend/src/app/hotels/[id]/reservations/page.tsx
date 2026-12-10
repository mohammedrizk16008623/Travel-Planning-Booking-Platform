import Link from "next/link";
import { Suspense } from "react";

import { Pagination } from "@/features/blog/components/Pagination";
import type { HotelReservationList } from "@/features/hotel-bookings/types";
import { Loading, PlatformFrame } from "@/features/platform/components";
import { errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";
import type { SearchParams } from "@/features/platform/types";
import { contrailUi as ui } from "@/features/platform/contrail-ui";
import { pageFromQuery } from "@/features/platform/pagination";

const STATUSES = ["Pending Payment", "Confirmed", "Completed", "Cancelled", "Expired"];

type Params = Promise<{ id: string }>;

export default function ReservationsPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <PlatformFrame>
      <main className={ui.page}>
        <h1 className={`${ui.title} mb-6`}>Hotel reservations</h1>
        <Suspense fallback={<Loading />}>
          <Reservations params={params} searchParams={searchParams} />
        </Suspense>
      </main>
    </PlatformFrame>
  );
}

async function Reservations({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { id } = await params;
  const search = await searchParams;
  const status = STATUSES.find((s) => s === search.status);
  const page = pageFromQuery(search.page);
  const base = `/hotels/${id}/reservations`;

  await requireUser(base, ["hotel_moderator"]);

  const query = new URLSearchParams({ page: String(page) });
  if (status) query.set("status", status);

  let data: HotelReservationList;
  try {
    data = await serverApi<HotelReservationList>(`/hotels/${encodeURIComponent(id)}/reservations?${query}`);
  } catch (error) {
    return <p role="alert" className={ui.error}>{errorMessage(error)}</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
        <Link href={base} className={status ? ui.secondary : ui.button}>All</Link>
        {STATUSES.map((s) => (
          <Link key={s} href={`${base}?status=${encodeURIComponent(s)}`} className={s === status ? ui.button : ui.secondary}>
            {s}
          </Link>
        ))}
      </nav>

      {data.items.length === 0 ? (
        <div className={ui.card}>
          <p className="mb-4">No reservations to show.</p>
          <Link href={base} className={ui.secondary}>Show all</Link>
        </div>
      ) : (
        data.items.map((item) => (
          <article key={item.id} className={ui.card}>
            <p className="font-semibold">{item.guest.name} · {item.status}</p>
            <p className={ui.muted}>{item.guest.email} {item.bookingReference}</p>
            <p>{item.checkInDate.slice(0, 10)} to {item.checkOutDate.slice(0, 10)}</p>
            {item.rooms.map((room) => (
              <p key={room.roomId} className={ui.muted}>
                Room {room.roomNumber}: {room.adults} adults, {room.children} children
              </p>
            ))}
            <p className="font-semibold">{item.totalPrice} {item.currency}</p>
          </article>
        ))
      )}

      <Pagination basePath={base} params={{ status }} page={data.meta.page} totalPages={data.meta.totalPages} />
    </div>
  );
}