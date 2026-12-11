import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";

import "@/features/flight-bookings/components/motion.css";
import { ErrorNote, Loading, Pager } from "@/features/flight-bookings/components/parts";
import { localDay, money, travellers } from "@/features/flight-bookings/format";
import type { FlightBookingGroup, FlightBookingList, FlightBookingSummary } from "@/features/flight-bookings/types";
import { ui } from "@/features/flight-bookings/ui";
import { errorMessage } from "@/features/platform/errors";
import { pageFromQuery } from "@/features/platform/pagination";
import { requireUser, serverApi } from "@/features/platform/server";

export const metadata = { title: "My flights" };

const GROUPS: { id: FlightBookingGroup; label: string }[] = [
  { id: "upcoming", label: "Upcoming" },
  { id: "pending", label: "Awaiting payment" },
  { id: "past", label: "Past" },
  { id: "cancelled", label: "Cancelled" },
];

const EMPTY: Record<FlightBookingGroup, string> = {
  upcoming: "No trips coming up. Find a flight and it will wait for you here.",
  pending: "No seats on hold. A hold lasts 10 minutes while you add passengers and pay.",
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
  return (
    <div className="space-y-8">
      <header className="rise-in flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <p className={ui.kicker}>Your journeys</p>
          <h1 className={ui.title}>My flights</h1>
          <p className={ui.muted}>Every booking on one board. Open a row for tickets, refunds and cancelling.</p>
        </div>
        <Link href="/#plan" className={ui.ghost}>
          Plan another trip
        </Link>
      </header>

      <nav aria-label="Booking groups" className="flex flex-wrap gap-2">
        {GROUPS.map((g) => (
          <Link
            key={g.id}
            href={`/flight-bookings?group=${g.id}`}
            aria-current={group === g.id ? "page" : undefined}
            className={`-skew-x-6 border-[1.5px] border-navy px-4 py-2 font-display text-sm font-extrabold italic uppercase tracking-wide transition ${
              group === g.id ? "bg-navy text-cream-light shadow-[0.22rem_0.22rem_0_var(--color-magenta)]" : "bg-cream-light text-navy hover:-translate-y-0.5 hover:shadow-[0.18rem_0.18rem_0_var(--color-navy)]"
            }`}
          >
            <span className="inline-block skew-x-6">
              {g.label} <span className="opacity-70">{bookings.counts[g.id] ?? 0}</span>
            </span>
          </Link>
        ))}
      </nav>

      <section className="board rise-in" style={{ ["--delay" as string]: "0.1s" }} aria-label={`${label} flights`}>
        <div className="board-head">
          <p className="font-display text-2xl font-extrabold italic tracking-[-0.03em] text-cream-light sm:text-3xl">
            <svg aria-hidden viewBox="0 0 24 24" className="mr-2 inline-block size-7 -rotate-45 fill-cream-light align-[-0.15em]">
              <path d="M21 12c0-.8-.7-1.3-1.5-1.3H15L10 3H8l2.5 7.7H6L4.3 8.5H3l1 3.5-1 3.5h1.3L6 13.3h4.5L8 21h2l5-7.7h4.5c.8 0 1.5-.5 1.5-1.3z" />
            </svg>
            {group === "past" ? "Arrivals" : "Departures"}
          </p>
          <p className="text-[0.65rem] font-bold uppercase tracking-[0.18em] text-cream-light/60">{label}</p>
        </div>
        <div className="board-cols" aria-hidden>
          <span>Date</span>
          <span>Time</span>
          <span>Flight</span>
          <span>Route</span>
          <span className="text-right">Status</span>
        </div>
        {bookings.items.length === 0 ? (
          <div className="px-4 py-8 text-center sm:px-6">
            <Image src="/art/flights/luggage-tag.webp" alt="" width={440} height={440} className="float-y mx-auto mb-4 h-auto w-32" />
            <Flaps text="NO FLIGHTS" delay={0.2} className="text-xl sm:text-2xl" />
            <p className="mx-auto mt-4 max-w-md text-sm text-cream-light/75">{EMPTY[group]}</p>
            <Link href={group === "upcoming" ? "/#plan" : "/flight-bookings?group=upcoming"} className="mt-5 inline-block text-xs font-bold uppercase tracking-[0.14em] text-cream-light underline underline-offset-4 hover:text-magenta">
              {group === "upcoming" ? "Plan a trip" : "Upcoming flights"}
            </Link>
          </div>
        ) : (
          <ul>
            {bookings.items.map((booking, i) => (
              <li key={booking.id}>
                <BoardRow booking={booking} delay={0.25 + i * 0.12} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <Pager meta={bookings.meta} label="Booking pages" href={(p) => `/flight-bookings?group=${group}&page=${p}`} />
    </div>
  );
}

const STATUS_WORD: Record<string, string> = {
  "Pending Payment": "PAY NOW",
  Confirmed: "ON TIME",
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
        <span key={i} aria-hidden className="flap" style={{ ["--delay" as string]: `${delay + i * 0.035}s`, ["--turns" as string]: 3 + ((i * 7) % 5) }}>
          <span>{c === " " ? "\u00a0" : c}</span>
        </span>
      ))}
    </span>
  );
}

function BoardRow({ booking, delay }: { booking: FlightBookingSummary; delay: number }) {
  const [from, to] = booking.route.split(" - ");
  const cabins = [...new Set(booking.cabinClasses ?? [])].join(" / ");
  const [, month, day] = booking.departureLocal.date.split("-");
  const date = `${day} ${MONTHS[Number(month) - 1] ?? ""}`;
  const word = STATUS_WORD[booking.status] ?? booking.status.toUpperCase();
  const tone = booking.status === "Pending Payment" ? "board-status-act" : booking.status === "Cancelled" || booking.status === "Expired" ? "board-status-off" : "";
  return (
    <Link href={`/flight-bookings/${booking.id}`} className="board-row group">
      <Flaps text={date} delay={delay} className="text-sm sm:text-base" />
      <Flaps text={booking.departureLocal.time} delay={delay + 0.05} className="text-sm sm:text-base" />
      <Flaps text={booking.flightNumbers[0] ?? ""} delay={delay + 0.1} className="text-sm sm:text-base" />
      <div className="min-w-0">
        <p className="flex items-center gap-2">
          <Flaps text={from} delay={delay + 0.15} className="text-lg sm:text-xl" />
          <span className="font-display text-lg font-extrabold text-cream-light/50" aria-label={booking.tripType === "round-trip" ? "round trip to" : "to"}>
            {booking.tripType === "round-trip" ? "⇄" : "→"}
          </span>
          <Flaps text={to} delay={delay + 0.2} className="text-lg sm:text-xl" />
        </p>
        <p className="mt-1.5 truncate text-xs text-cream-light/65">
          {booking.bookingReference ? `Ref ${booking.bookingReference}` : "Reference after payment"} · {travellers(booking.passengerCounts)}
          {cabins && ` · ${cabins}`}
          {booking.returnDepartureLocal && ` · back ${localDay(booking.returnDepartureLocal.date)}`} · {money(booking.totalPrice, booking.currency)}
        </p>
      </div>
      <div className="flex items-center justify-between gap-3 sm:justify-end">
        <Flaps text={word} delay={delay + 0.3} className={`text-xs sm:text-sm ${tone}`} />
        <span aria-hidden className="text-cream-light/40 transition group-hover:translate-x-1 group-hover:text-magenta">
          →
        </span>
      </div>
    </Link>
  );
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
