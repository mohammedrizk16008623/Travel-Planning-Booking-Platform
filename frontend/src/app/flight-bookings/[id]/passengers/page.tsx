import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";

import { HoldTimer } from "@/features/flight-bookings/components/HoldTimer";
import { RouteHeader, routeOf } from "@/features/flight-bookings/components/RouteHeader";
import { PassengerForm } from "@/features/flight-bookings/components/PassengerForm";
import { ErrorNote, Loading, Steps } from "@/features/flight-bookings/components/parts";
import { travellers } from "@/features/flight-bookings/format";
import { holdOpen, loadBooking } from "@/features/flight-bookings/server";
import { ui } from "@/features/flight-bookings/ui";

export const metadata = { title: "Passenger details" };

type Params = Promise<{ id: string }>;

/** FLT-19: passenger details and extra bags for a held booking. */
export default function PassengersPage({ params }: { params: Params }) {
  return (
    <main className={ui.narrow}>
      <Suspense fallback={<Loading label="Loading your booking" />}>
        <Passengers params={params} />
      </Suspense>
    </main>
  );
}

async function Passengers({ params }: { params: Params }) {
  const { id } = await params;
  const result = await loadBooking(id, "/passengers");
  if ("error" in result) return <ErrorNote message={result.error} back={{ href: "/flight-bookings?group=pending", label: "My flights" }} />;
  const { booking } = result;

  if (!holdOpen(booking)) {
    return (
      <div className="space-y-5">
        <h1 className={ui.title}>{booking.status === "Pending Payment" || booking.status === "Expired" ? "This hold has run out" : "Passenger details are closed"}</h1>
        <p className={ui.muted}>
          {booking.status === "Pending Payment" || booking.status === "Expired"
            ? "The 10 minutes are up and the seats went back on sale. Start again from the flight to hold new seats."
            : `This booking is ${booking.status.toLowerCase()}, so its passengers can no longer be changed here.`}
        </p>
        <Link href={`/flight-bookings/${booking.id}`} className={ui.secondary}>
          View the booking
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <header className="space-y-6">
        <Steps current="Passengers" />
        <RouteHeader {...routeOf(booking.segments)} />
        <div className="grid items-end gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <div className="flex items-center gap-5">
            <Image src="/art/flights/passport.webp" alt="" width={560} height={560} priority className="float-y hidden h-auto w-28 shrink-0 sm:block" />
            <div>
              <p className={ui.kicker}>{travellers(booking.passengerCounts)}</p>
              <h1 className={ui.title}>Who is flying?</h1>
              <p className={`${ui.muted} mt-2`}>Each pass fills in as you type. Use the names exactly as they are on the passport or ID.</p>
            </div>
          </div>
          <HoldTimer expiresAt={booking.holdExpiresAt!} />
        </div>
      </header>
      <PassengerForm booking={booking} />
    </div>
  );
}
