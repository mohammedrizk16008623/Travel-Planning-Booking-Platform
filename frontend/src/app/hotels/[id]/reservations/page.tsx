import Link from "next/link";
import { Suspense } from "react";

import { Pagination } from "@/features/blog/components/Pagination";
import { people, StatusBadge } from "@/features/hotel-bookings/parts";
import type { HotelReservationList } from "@/features/hotel-bookings/types";
import { money, shortDate } from "@/features/hotels/format";
import { HotelTabs } from "@/features/hotels/manage/workspace";
import { ui } from "@/features/hotels/ui";
import { Loading } from "@/features/platform/components";
import { errorMessage } from "@/features/platform/errors";
import { pageFromQuery } from "@/features/platform/pagination";
import { requireUser, serverApi } from "@/features/platform/server";
import "@/features/platform/stack-table.css";
import type { SearchParams } from "@/features/platform/types";

export const metadata = { title: "Hotel reservations" };

const STATUSES = ["Pending Payment", "Confirmed", "Completed", "Cancelled", "Expired"];

type Params = Promise<{ id: string }>;

/** HTL-22: the moderator's list of reservations for their hotel. */
export default function ReservationsPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<Loading />}>
        <Reservations params={params} searchParams={searchParams} />
      </Suspense>
    </main>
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
    <div className="flex flex-col gap-6">
      <header>
        <p className={ui.kicker}>Hotel moderator workspace</p>
        <h1 className={ui.title}>Reservations</h1>
      </header>
      <HotelTabs active="/reservations" hotelId={id} />

      <nav aria-label="Filter by status" className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {[undefined, ...STATUSES].map((s) => (
          <Link
            key={s ?? "all"}
            href={s ? `${base}?status=${encodeURIComponent(s)}` : base}
            aria-current={s === status ? "page" : undefined}
            className="border-b-2 border-transparent py-2 font-bold text-navy/70 hover:text-navy aria-[current=page]:border-magenta aria-[current=page]:text-navy"
          >
            {s ?? "All"}
          </Link>
        ))}
      </nav>

      {data.items.length === 0 ? (
        <p className={`${ui.card} ${ui.muted}`}>{status ? `No ${status.toLowerCase()} reservations.` : "No reservations yet."}</p>
      ) : (
        <div className="min-w-0 overflow-x-auto border border-navy/20 bg-cream-light">
          <table className={`${ui.table} stack-table`}>
            <caption className="sr-only">Reservations at your hotel</caption>
            <thead>
              <tr>{["Guest", "Stay", "Rooms", "Total", "Status"].map((label) => <th key={label} scope="col" className={ui.th}>{label}</th>)}</tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={item.id}>
                  <td className={ui.td} data-label="">
                    <p className="font-semibold">{item.guest.name}</p>
                    <p className={`${ui.muted} break-all`}>{item.guest.email}</p>
                  </td>
                  <td className={ui.td} data-label="Stay">
                    <div>
                      <p className="whitespace-nowrap">{shortDate(item.checkInDate)} to {shortDate(item.checkOutDate)}</p>
                      <p className={ui.muted}>{item.bookingReference ?? "No reference yet"}</p>
                    </div>
                  </td>
                  <td className={ui.td} data-label="Rooms">
                    <div>{item.rooms.map((room) => <p key={room.roomId}>Room {room.roomNumber}, {people(room.adults, room.children)}</p>)}</div>
                  </td>
                  <td className={`${ui.td} whitespace-nowrap font-semibold`} data-label="Total">{money(item.totalPrice, item.currency ?? "EGP")}</td>
                  <td className={ui.td} data-label="Status"><div><StatusBadge status={item.status} /></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination basePath={base} params={{ status }} page={data.meta.page} totalPages={data.meta.totalPages} />
    </div>
  );
}
