import { Suspense } from "react";
import type { Metadata } from "next";
import { requireUser, serverApi } from "@/features/platform/server";
import { ui } from "@/features/platform/ui";
import { BookingFilters } from "@/features/admin-accounts/BookingFilters";
import { BookingsTable } from "@/features/admin-accounts/BookingsTable";
import { EmptyList, ListPagination, LoadError, LoadingList } from "@/features/admin-accounts/ListStates";
import { listQuery } from "@/features/admin-accounts/query";
import { bookingStatuses, type AdminBooking, type ListResult, type SearchParams } from "@/features/admin-accounts/types";

export const metadata: Metadata = { title: "Bookings" };

export default function BookingsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <main className={ui.page}><Suspense fallback={<LoadingList />}><Bookings searchParams={searchParams} /></Suspense></main>;
}

async function Bookings({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = listQuery(await searchParams, ["type", "status", "startDate", "endDate"]);
  await requireUser(`/admin/bookings?${query}`, ["admin"]);
  let result: ListResult<AdminBooking> | undefined;
  let error: unknown;
  try {
    const apiQuery = new URLSearchParams(query);
    for (const key of ["startDate", "endDate"]) {
      const value = query.get(key);
      if (!value) continue;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) throw new Error("Choose valid dates using the date filters.");
      apiQuery.set(key, `${value}T${key === "endDate" ? "23:59:59.999" : "00:00:00.000"}Z`);
    }
    if (query.has("startDate") && query.has("endDate") && query.get("startDate")! > query.get("endDate")!) throw new Error("The end date must be on or after the start date.");
    const status = query.get("status");
    if (status && !bookingStatuses.some((valid) => valid === status)) throw new Error("Choose one of the available booking statuses.");
    result = await serverApi<ListResult<AdminBooking>>(`/admin/bookings?${apiQuery}`);
  } catch (cause) { error = cause; }
  return <div className="space-y-6">
    <div><h1 className={ui.title}>Platform bookings</h1><p className={`${ui.muted} mt-2`}>Inspect flight and hotel bookings across all travellers. Times for flights use each airport&apos;s local time zone.</p></div>
    <BookingFilters key={query.toString()} query={query.toString()} />
    {result ? <>{result.data.length ? <BookingsTable bookings={result.data} /> : <EmptyList message="No bookings match these filters." href="/admin/bookings" />}<ListPagination pagination={result.pagination} href="/admin/bookings" query={query.toString()} /></> : <LoadError error={error} href={`/admin/bookings?${query}`} />}
  </div>;
}
