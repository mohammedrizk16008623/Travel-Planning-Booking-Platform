import Link from "next/link";
import { Suspense } from "react";

import { BoardingPass } from "@/features/flight-bookings/components/BoardingPass";
import { KioskPass } from "@/features/flight-bookings/components/KioskPass";
import { ErrorNote, Loading } from "@/features/flight-bookings/components/parts";
import { AwaitConfirmation, TicketDownload } from "@/features/flight-bookings/components/TicketActions";
import { localDay, money, plural } from "@/features/flight-bookings/format";
import type { FlightConfirmation } from "@/features/flight-bookings/types";
import { ui } from "@/features/flight-bookings/ui";
import { errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";

export const metadata = { title: "Booking confirmation" };

type Params = Promise<{ id: string }>;

/** FLT-23: the confirmation page, with the e-ticket once the booking is paid. */
export default function ConfirmationPage({ params }: { params: Params }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<Loading label="Loading your confirmation" />}>
        <Confirmation params={params} />
      </Suspense>
    </main>
  );
}

async function Confirmation({ params }: { params: Params }) {
  const { id } = await params;
  await requireUser(`/flight-bookings/${encodeURIComponent(id)}/confirmation`, ["user"]);
  let result: FlightConfirmation;
  try {
    result = await serverApi<FlightConfirmation>(`/flight-bookings/${encodeURIComponent(id)}/confirmation`);
  } catch (error) {
    return <ErrorNote message={errorMessage(error)} back={{ href: "/flight-bookings", label: "My flights" }} />;
  }

  const { ticket } = result;
  if (!ticket) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <p className={ui.kicker}>Booking status</p>
        <h1 className={ui.title}>{result.status === "Pending Payment" ? "Almost there" : `This booking is ${result.status.toLowerCase()}`}</h1>
        {result.status === "Pending Payment" ? (
          <AwaitConfirmation bookingId={id} />
        ) : (
          <p className={ui.muted}>
            {result.status === "Expired"
              ? "The seat hold ran out before the payment was confirmed, so no ticket was issued. A payment that arrived after that is refunded in full."
              : "No ticket is issued for this booking."}
          </p>
        )}
        <Link href={`/flight-bookings/${id}`} className={ui.secondary}>
          View the booking
        </Link>
      </div>
    );
  }

  const first = ticket.flights[0];
  return (
    <div className="space-y-12">
      <KioskPass ticket={ticket}>
        <div className="space-y-3">
          <p className={ui.kicker}>Booking confirmed</p>
          <h1 className={ui.title}>You&apos;re going. Have a good flight.</h1>
          <p className={ui.muted}>Your pass is printing. Drag it about, look closer, or print it. The PDF e-ticket is the one to keep.</p>
        </div>
        <dl className="grid grid-cols-1 gap-4 border-y-[1.5px] border-navy py-4 text-navy min-[22.5rem]:grid-cols-2">
          <div>
            <dt className={ui.label}>Reference</dt>
            <dd className="font-display text-2xl font-extrabold italic tracking-wide">{ticket.bookingReference}</dd>
          </div>
          <div>
            <dt className={ui.label}>Paid</dt>
            <dd className="font-display text-2xl font-extrabold italic">{money(ticket.totalPaid, ticket.currency)}</dd>
          </div>
          <div>
            <dt className={ui.label}>{ticket.flights.length === 2 ? "Out" : "Flight"}</dt>
            <dd className="font-semibold">
              {first.flightNumber} · {localDay(first.departureLocal.date)}, {first.departureLocal.time}
            </dd>
          </div>
          <div>
            <dt className={ui.label}>Travellers</dt>
            <dd className="font-semibold">{plural(ticket.passengers.length, "passenger")}</dd>
          </div>
        </dl>
        <TicketDownload bookingId={id} reference={ticket.bookingReference} />
        <p className="text-xs text-navy/60">A confirmation is in your notifications too.</p>
      </KioskPass>

      <h2 className={ui.subtitle}>Every pass</h2>
      <div className="space-y-10">
        {ticket.flights.map((leg, index) => (
          <BoardingPass key={`${leg.flightId}-${index}`} ticket={ticket} leg={leg} index={index} />
        ))}
      </div>

      <p className="text-xs text-navy/60">Times are local to each airport. Take a passport or ID matching the names above to the airport.</p>
      <div className="flex flex-wrap gap-4">
        <Link href={`/flight-bookings/${id}`} className={ui.secondary}>
          Booking details
        </Link>
        <Link href="/flight-bookings" className={ui.ghost}>
          All my flights
        </Link>
      </div>
    </div>
  );
}
