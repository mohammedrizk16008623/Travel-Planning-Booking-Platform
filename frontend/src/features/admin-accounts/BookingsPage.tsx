import { Suspense } from "react";
import { requireUser, serverApi } from "@/features/platform/server";
import { BookingFilters } from "./BookingFilters";
import { BookingsTable } from "./BookingsTable";
import { EmptyList, ListPagination, LoadError, LoadingList } from "./ListStates";
import { listQuery } from "./query";
import { bookingStatuses, type AdminBooking, type ListResult, type SearchParams } from "./types";
import { ui } from "./ui";

function bookingApiQuery(query: URLSearchParams): URLSearchParams {
  const filters = new URLSearchParams(query);
  const startDate = query.get("startDate");
  const endDate = query.get("endDate");

  for (const key of ["startDate", "endDate"] as const) {
    const value = filters.get(key);
    if (!value) continue;

    const date = new Date(value);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value
    ) {
      throw new Error("Choose valid dates using the date filters.");
    }

    const time = key === "endDate" ? "23:59:59.999" : "00:00:00.000";
    filters.set(key, `${value}T${time}Z`);
  }

  if (startDate && endDate && startDate > endDate) {
    throw new Error("The end date must be on or after the start date.");
  }

  const status = query.get("status");
  if (status && !bookingStatuses.some((value) => value === status)) {
    throw new Error("Choose one of the available booking statuses.");
  }

  return filters;
}

export default function BookingsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<LoadingList />}>
        <Bookings searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Bookings({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = listQuery(await searchParams, ["type", "status", "startDate", "endDate"]);
  const href = `/admin/bookings?${query}`;
  await requireUser(href, ["admin"]);

  let result: ListResult<AdminBooking> | undefined;
  let error: unknown;

  try {
    result = await serverApi<ListResult<AdminBooking>>(`/admin/bookings?${bookingApiQuery(query)}`);
  } catch (cause) {
    error = cause;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className={ui.title}>Platform bookings</h1>
        <p className={`${ui.muted} mt-2`}>Flight times use the airport’s local time zone when available.</p>
      </div>
      <BookingFilters key={query.toString()} query={query.toString()} />
      {result ? (
        <>
          {result.data.length > 0 ? (
            <BookingsTable bookings={result.data} />
          ) : (
            <EmptyList message="No bookings match these filters." href="/admin/bookings" />
          )}
          <ListPagination pagination={result.pagination} href="/admin/bookings" query={query.toString()} />
        </>
      ) : (
        <LoadError error={error} href={href} />
      )}
    </div>
  );
}