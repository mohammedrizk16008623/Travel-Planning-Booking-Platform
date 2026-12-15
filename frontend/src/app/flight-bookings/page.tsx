import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";

import "@/features/flight-bookings/components/motion.css";
import "@/features/flight-bookings/components/poster2d.css";
import { ErrorNote, Loading, Pager } from "@/features/flight-bookings/components/parts";
import { localDay, money, postcardFor, travellers } from "@/features/flight-bookings/format";
import type { FlightBookingGroup, FlightBookingList, FlightBookingSummary } from "@/features/flight-bookings/types";
import { ui } from "@/features/flight-bookings/ui";
import { errorMessage } from "@/features/platform/errors";
import { pageFromQuery } from "@/features/platform/pagination";
import { requireUser, serverApi } from "@/features/platform/server";

export const metadata = { title: "My flights" };

const GROUPS: { id: FlightBookingGroup; label: string }[] = [
  { id: "upcoming", label: "Upcoming" },
  { id: "pending", label: "Unpaid" },
  { id: "past", label: "Past" },
  { id: "cancelled", label: "Cancelled" },
];

const EMPTY: Record<FlightBookingGroup, string> = {
  upcoming: "No trips coming up. Find a flight and it will wait for you here.",
  pending: "Nothing waiting for payment. Seats are held for 10 minutes while you add passengers and pay.",
  past: "Flights you have taken will show here.",
  cancelled: "Nothing cancelled. Cancelled bookings and their refunds show here.",
};

type SearchParams = Promise<{ group?: string; page?: string }>;

/** FLT-25: my flight bookings, grouped, 10 per page (GEN-05). */
export default function FlightBookingsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<Loading label="Loading your flights" />}>
        <BookingList searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function BookingList({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const group = GROUPS.find((g) => g.id === params.group)?.id ?? "upcoming";
  const page = pageFromQuery(params.page);
  await requireUser(`/flight-bookings?group=${group}&page=${page}`, ["user"]);

  let bookings: FlightBookingList;
  try {
    bookings = await serverApi<FlightBookingList>(`/flight-bookings?group=${group}&page=${page}`);
  } catch (error) {
    return <ErrorNote message={errorMessage(error)} />;
  }

  const label = GROUPS.find((g) => g.id === group)!.label;
  const totalCount = GROUPS.reduce((sum, g) => sum + (bookings.counts[g.id] ?? 0), 0);

  return (
    <div className="space-y-8">
      <header className="rise-in flex flex-wrap items-end justify-between gap-4 border-b-[1.5px] border-navy/20 pb-6">
        <div className="space-y-2">
          <h1 className="font-display text-4xl font-extrabold italic leading-none tracking-[-0.04em] text-navy sm:text-5xl">
            My flights
          </h1>
          <p className="max-w-[54ch] text-base leading-6 text-navy/75">
            Every booking on one concourse board. Open any row for boarding passes, refunds, and cancellation.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-5">
          <p className="text-sm font-semibold tabular-nums text-navy/70">
            {totalCount} total {totalCount === 1 ? "booking" : "bookings"}
          </p>
          <Link href="/#plan" className={ui.primary}>
            <span>Plan another trip</span>
          </Link>
        </div>
      </header>

      <div className="rise-in ribbon-pause" style={{ ["--delay" as string]: "0.08s" }}>
        <nav aria-label="Booking groups" className="gate-tabs px-1 sm:px-3">
          {GROUPS.map((g) => (
            <Link
              key={g.id}
              href={`/flight-bookings?group=${g.id}`}
              aria-current={group === g.id ? "page" : undefined}
              className="gate-tab"
            >
              <span>{g.label}</span>
              <span className="gate-tab-count">{bookings.counts[g.id] ?? 0}</span>
            </Link>
          ))}
        </nav>

        <section className="concourse-board board" aria-label={`${label} flights`}>
          <div aria-hidden className="ribbon-baggage border-b-[1.5px] border-navy" />

          <div className="board-head">
            <p className="font-display text-2xl font-extrabold italic tracking-[-0.03em] text-cream-light sm:text-3xl">
              <svg aria-hidden viewBox="0 0 24 24" className="mr-2.5 inline-block size-7 -rotate-45 fill-cream-light align-[-0.15em]">
                <path d="M21 12c0-.8-.7-1.3-1.5-1.3H15L10 3H8l2.5 7.7H6L4.3 8.5H3l1 3.5-1 3.5h1.3L6 13.3h4.5L8 21h2l5-7.7h4.5c.8 0 1.5-.5 1.5-1.3z" />
              </svg>
              {group === "past" ? "Arrivals" : "Departures"}
            </p>
            <p className="text-xs font-semibold tabular-nums text-cream-light/70">
              {label} · {bookings.meta.totalItems} {bookings.meta.totalItems === 1 ? "flight" : "flights"}
            </p>
          </div>

          <div className="board-cols" aria-hidden>
            <span>Date</span>
            <span>Time</span>
            <span>Flight</span>
            <span>Route</span>
            <span className="text-right">Status</span>
          </div>

          {bookings.items.length === 0 ? (
            <div className="px-4 py-10 text-center sm:px-6">
              <div className="mx-auto mb-5 inline-flex border-[1.5px] border-cream-light/25 bg-cream-light p-3 shadow-[0.35rem_0.35rem_0_var(--color-magenta)]">
                <Image src="/art/flights/luggage-tag.webp" alt="" width={440} height={440} className="float-y h-auto w-28" />
              </div>
              <div>
                <Flaps text="NO FLIGHTS" delay={0.2} className="text-xl sm:text-2xl" />
              </div>
              <p className="mx-auto mt-4 max-w-md text-sm leading-6 text-cream-light/80">{EMPTY[group]}</p>
              <Link
                href={group === "upcoming" ? "/#plan" : "/flight-bookings?group=upcoming"}
                className="mt-5 inline-flex items-center gap-2 border-b-2 border-cream-light pb-1 font-display text-sm font-bold italic uppercase tracking-wide text-cream-light transition-colors duration-200 hover:border-magenta hover:text-magenta"
              >
                {group === "upcoming" ? "Plan a trip" : "View upcoming flights"}
              </Link>
            </div>
          ) : (
            <ul>
              {bookings.items.map((booking, i) => (
                <li key={booking.id}>
                  <BoardRow booking={booking} delay={0.2 + i * 0.1} />
                </li>
              ))}
            </ul>
          )}

          <div aria-hidden className="ribbon-baggage ribbon-baggage-reverse border-t-[1.5px] border-navy opacity-90" />
        </section>
      </div>

      <Pager meta={bookings.meta} label="Booking pages" href={(p) => `/flight-bookings?group=${group}&page=${p}`} />
    </div>
  );
}

const STATUS_WORD: Record<string, string> = {
  "Pending Payment": "PAY NOW",
  Confirmed: "CONFIRMED",
  Completed: "LANDED",
  Expired: "EXPIRED",
  Cancelled: "CANCELLED",
};

/** Letters on split flaps that flip into place as the board fills in */
function Flaps({ text, delay, className = "" }: { text: string; delay: number; className?: string }) {
  return (
    <span className={`inline-flex gap-[2px] ${className}`}>
      <span className="sr-only">{text}</span>
      {[...text].map((c, i) => (
        <span key={i} aria-hidden className="flap" style={{ ["--delay" as string]: `${delay + i * 0.03}s`, ["--turns" as string]: 3 + ((i * 7) % 5) }}>
          <span>{c === " " ? "\u00a0" : c}</span>
        </span>
      ))}
    </span>
  );
}

function BoardRow({ booking, delay }: { booking: FlightBookingSummary; delay: number }) {
  const [from = "", to = ""] = booking.route.split(" - ");
  const cabins = [...new Set(booking.cabinClasses ?? [])].join(" / ");
  const [, month, day] = booking.departureLocal.date.split("-");
  const date = `${day} ${MONTHS[Number(month) - 1] ?? ""}`;
  const word = STATUS_WORD[booking.status] ?? booking.status.toUpperCase();
  const tone = booking.status === "Pending Payment" ? "board-status-act" : booking.status === "Cancelled" || booking.status === "Expired" ? "board-status-off" : "";
  const card = postcardFor(to.trim());

  return (
    <Link href={`/flight-bookings/${booking.id}`} className="board-row concourse-row group">
      <Flaps text={date} delay={delay} className="text-sm sm:text-base" />
      <Flaps text={booking.departureLocal.time} delay={delay + 0.05} className="text-sm sm:text-base" />
      <Flaps text={booking.flightNumbers[0] ?? ""} delay={delay + 0.1} className="text-sm sm:text-base" />
      <div className="flex min-w-0 items-center gap-3">
        {card && (
          <Image
            src={card}
            alt=""
            width={160}
            height={104}
            className="hidden h-11 w-16 shrink-0 -rotate-2 border border-cream-light/40 object-cover shadow-[2px_2px_0_var(--color-magenta)] transition-transform duration-200 group-hover:rotate-0 sm:block"
          />
        )}
        <div className="min-w-0">
          <p className="flex items-center gap-2">
            <Flaps text={from} delay={delay + 0.15} className="text-lg sm:text-xl" />
            <span className="font-display text-lg font-extrabold text-cream-light/55" aria-label={booking.tripType === "round-trip" ? "round trip to" : "to"}>
              {booking.tripType === "round-trip" ? "⇄" : "→"}
            </span>
            <Flaps text={to} delay={delay + 0.2} className="text-lg sm:text-xl" />
          </p>
          <p className="mt-1.5 truncate text-xs tabular-nums text-cream-light/70">
            {booking.bookingReference ? `Ref ${booking.bookingReference}` : "Reference after payment"} · {travellers(booking.passengerCounts)}
            {cabins && ` · ${cabins}`}
            {booking.returnDepartureLocal && ` · back ${localDay(booking.returnDepartureLocal.date)}`} · {money(booking.totalPrice, booking.currency)}
          </p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 sm:justify-end">
        <Flaps text={word} delay={delay + 0.3} className={`text-xs sm:text-sm ${tone}`} />
        <span aria-hidden className="text-cream-light/50 transition-transform duration-200 group-hover:translate-x-1 group-hover:text-magenta">
          →
        </span>
      </div>
    </Link>
  );
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
