
import Link from "next/link";
import { Suspense } from "react";

import { errorMessage } from "@/features/platform/errors";
import {
  requireUser,
  serverApi,
} from "@/features/platform/server";

import type {
  FlightBookingGroup,
  FlightBookingList,
} from "@/features/flight-bookings/types";

import { formatRefundMajor } from "@/features/refunds/types";
import { ui } from "@/features/itineraries/ui";
import { pageFromQuery } from "@/features/platform/pagination";

const GROUPS = [
  "upcoming",
  "pending",
  "past",
  "cancelled",
] as const;

type SearchParams = Promise<{
  group?: string;
  page?: string;
}>;

export default function FlightBookingsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <main className={ui.page}>
      <Suspense
        fallback={
          <p role="status">Loading flight bookings...</p>
        }
      >
        <BookingList searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function BookingList({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;

  const group: FlightBookingGroup =
    GROUPS.includes(
      params.group as FlightBookingGroup,
    )
      ? (params.group as FlightBookingGroup)
      : "upcoming";

    const page = pageFromQuery(params.page);

  await requireUser(
    `/flight-bookings?group=${group}&page=${page}`,
    ["user"],
  );

  let bookings: FlightBookingList;

  try {
    bookings = await serverApi<FlightBookingList>(
      `/flight-bookings?group=${group}&page=${page}`,
    );
  } catch (error) {
    return (
      <p role="alert" className={ui.error}>
        {errorMessage(error)}
      </p>
    );
  }

  return (
    <div className="space-y-8">
      <header className="panel space-y-3 p-6">
        <p className={ui.label}>Your journeys</p>

        <h1 className={ui.title}>
          My flight bookings
        </h1>

        <p className={ui.muted}>
          Review your reservations and track
          cancellation refunds.
        </p>
      </header>

      <nav
        aria-label="Booking categories"
        className="flex flex-wrap gap-4"
      >
        {GROUPS.map((item) => (
          <Link
            key={item}
            href={`/flight-bookings?group=${item}`}
            aria-current={
              group === item ? "page" : undefined
            }
            className={
              "border-b-2 pb-2 text-xs font-bold " +
              "uppercase tracking-wider " +
              (group === item
                ? "border-magenta text-navy"
                : "border-transparent text-navy/60")
            }
          >
            {item} ({bookings.counts[item] ?? 0})
          </Link>
        ))}
      </nav>
    {bookings.items.length === 0 ? (
  <section
    className="panel space-y-4 p-6 sm:p-8"
    aria-labelledby="empty-flight-bookings"
  >
    <h2
      id="empty-flight-bookings"
      className={ui.subtitle}
    >
      No {group} flight bookings
    </h2>

    <p className={ui.muted}>
      There are no flight bookings in this
      category. You can review another
      booking category.
    </p>

    <Link
      href={
        group === "upcoming"
          ? "/flight-bookings?group=past"
          : "/flight-bookings?group=upcoming"
      }
      className={ui.secondary}
    >
      {group === "upcoming"
        ? "View past bookings"
        : "View upcoming bookings"}
    </Link>
  </section>
) : (
        <ul className="space-y-5">
          {bookings.items.map((booking) => (
            <li key={booking.id}>
              <Link
                href={`/flight-bookings/${booking.id}`}
                className="panel panel-lift block space-y-3 p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className={ui.subtitle}>
                    {booking.route}
                  </h2>
                  <span className="text-xs font-bold uppercase tracking-wider">
                    {booking.status}
                  </span>
                </div>

                <p className="text-sm text-navy/70">
                  {booking.flightNumbers.join(" / ")}
                </p>

                <p className="text-sm">
                  Departure: {booking.departureLocal.date}
                  {" "}at {booking.departureLocal.time}
                </p>

                <p className="font-display font-bold">
                  {formatRefundMajor(
                    booking.totalPrice,
                    booking.currency,
                  )}
                </p>

                {booking.bookingReference && (
                  <p className="text-xs text-navy/70">
                    Reference: {booking.bookingReference}
                  </p>
                )}

                <p className="text-sm font-bold uppercase text-magenta">
                  View booking details
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {bookings.meta.totalPages > 1 && (
        <nav
          aria-label="Booking pages"
          className="flex items-center justify-between gap-4"
        >
          {page > 1 ? (
            <Link
              className={ui.secondary}
              href={`/flight-bookings?group=${group}&page=${page - 1}`}
            >
              Previous
            </Link>
          ) : (
            <span />
          )}

          <span className="text-sm text-navy/70">
            Page {bookings.meta.page} of{" "}
            {bookings.meta.totalPages}
          </span>

          {page < bookings.meta.totalPages ? (
            <Link
              className={ui.secondary}
              href={`/flight-bookings?group=${group}&page=${page + 1}`}
            >
              Next
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
