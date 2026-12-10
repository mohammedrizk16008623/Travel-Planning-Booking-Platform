import { connection } from "next/server";
import { Suspense } from "react";

import { first, isoDay, shortDate } from "@/features/hotels/format";
import { HotelWorkspace } from "@/features/hotels/manage/workspace";
import type { RoomStatus } from "@/features/hotels/types";
import { Loading } from "@/features/platform/components";
import { errorMessage } from "@/features/platform/errors";
import { serverApi } from "@/features/platform/server";
import type { SearchParams } from "@/features/platform/types";
import { ui } from "@/features/platform/ui";

export const metadata = { title: "Room status" };

const BADGE: Record<RoomStatus["status"], string> = {
  Available: "bg-emerald-100 text-emerald-900",
  Booked: "bg-sky-100 text-sky-900",
  Blocked: "bg-slate-200 text-slate-800",
};

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <main className={ui.page}><Suspense fallback={<Loading />}><Calendar searchParams={searchParams} /></Suspense></main>;
}

async function Calendar({ searchParams }: { searchParams: SearchParams }) {
  await connection(); // "today" must be read at request time
  const params = await searchParams;
  const startDate = first(params.startDate) || isoDay(0);
  const endDate = first(params.endDate) || isoDay(7);

  return (
    <HotelWorkspace tab="/calendar" title="See whether each room is Available, Booked or Blocked for a date range.">
      {(hotel) => (
        <>
          <form method="get" className={`${ui.card} grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end`}>
            <label className={ui.label}>From<input type="date" name="startDate" required defaultValue={startDate} className={ui.input} /></label>
            <label className={ui.label}>To<input type="date" name="endDate" required defaultValue={endDate} className={ui.input} /></label>
            <button type="submit" className={ui.button}>Show status</button>
          </form>
          <Suspense fallback={<Loading />}>
            <StatusTable hotelId={hotel._id} startDate={startDate} endDate={endDate} />
          </Suspense>
        </>
      )}
    </HotelWorkspace>
  );
}

async function StatusTable({ hotelId, startDate, endDate }: { hotelId: string; startDate: string; endDate: string }) {
  if (endDate <= startDate) return <p role="alert" className={ui.error}>The end date must be after the start date.</p>;

  // The endpoint pages by 10 (GEN-05) and reports the total in headers;
  // read pages until a short one so the moderator sees every room.
  const rooms: RoomStatus[] = [];
  try {
    for (let page = 1; page <= 50; page++) {
      const batch = await serverApi<RoomStatus[]>(
        `/hotels/${hotelId}/availability?${new URLSearchParams({ startDate, endDate, page: String(page) })}`,
      );
      rooms.push(...batch);
      if (batch.length < 10) break;
    }
  } catch (error) {
    return <p role="alert" className={ui.error}>{errorMessage(error)}</p>;
  }

  if (rooms.length === 0) return <p className={`${ui.card} text-slate-600`}>Your hotel has no rooms yet.</p>;

  const count = (s: RoomStatus["status"]) => rooms.filter((r) => r.status === s).length;
  return (
    <section aria-labelledby="status-title" className="flex flex-col gap-3">
      <h2 id="status-title" className={ui.subtitle}>{startDate} to {endDate}</h2>
      <p className={ui.muted}>{count("Available")} available · {count("Booked")} booked · {count("Blocked")} blocked</p>
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className={ui.table}>
          <thead>
            <tr>
              <th scope="col" className={ui.th}>Room</th>
              <th scope="col" className={ui.th}>Type</th>
              <th scope="col" className={ui.th}>Status</th>
              <th scope="col" className={ui.th}>Details</th>
            </tr>
          </thead>
          <tbody>
            {rooms.map((room) => (
              <tr key={room.roomId}>
                <td className={`${ui.td} font-semibold`}>{room.roomNumber}</td>
                <td className={ui.td}>{room.type}</td>
                <td className={ui.td}><span className={`rounded-full px-3 py-1 text-xs font-semibold ${BADGE[room.status]}`}>{room.status}</span></td>
                <td className={`${ui.td} text-slate-600`}>
                  {room.status === "Booked" && <>Reservation {room.reservationReferences.join(", ")}</>}
                  {room.status === "Blocked" && (
                    !room.isActive ? "Room is deactivated"
                      : room.blockedRanges.length > 0
                        ? room.blockedRanges.map((r) => `${shortDate(r.startDate)} → ${shortDate(r.endDate)}${r.reason ? ` (${r.reason})` : ""}`).join("; ")
                        : "Not open for booking on all of these dates"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
