import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Legs, Passengers, Receipt } from "@/features/flight-bookings/components/BookingSummary";
import { RouteHeader, routeOf } from "@/features/flight-bookings/components/RouteHeader";
import { HoldTimer } from "@/features/flight-bookings/components/HoldTimer";
import { ErrorNote, Loading, Steps } from "@/features/flight-bookings/components/parts";
import { travellers } from "@/features/flight-bookings/format";
import { holdOpen, loadBooking } from "@/features/flight-bookings/server";
import { ui } from "@/features/flight-bookings/ui";

export const metadata = { title: "Review your booking" };

type Params = Promise<{ id: string }>;

/** FLT-21: the booking summary (flights, passengers, baggage, total) before payment. */
export default function ReviewPage({ params }: { params: Params }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<Loading label="Loading your booking" />}>
        <Review params={params} />
      </Suspense>
    </main>
  );
}

async function Review({ params }: { params: Params }) {
  const { id } = await params;
  const result = await loadBooking(id, "/review");
  if ("error" in result) return <ErrorNote message={result.error} back={{ href: "/flight-bookings?group=pending", label: "My flights" }} />;
  const { booking } = result;

  // Paid or gone: the booking page tells the rest
  if (!holdOpen(booking)) redirect(`/flight-bookings/${booking.id}`);
  // Nothing to review before the passengers are in
  if (!booking.detailsSubmittedAt) redirect(`/flight-bookings/${booking.id}/passengers`);

  return (
    <div className="space-y-8">
      <header className="space-y-6">
        <Steps current="Review" />
        <RouteHeader {...routeOf(booking.segments)} />
        <div className="grid items-end gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <div>
            <p className={ui.kicker}>{travellers(booking.passengerCounts)}</p>
            <h1 className={ui.title}>Check everything, then pay</h1>
          </div>
          <HoldTimer expiresAt={booking.holdExpiresAt!} />
        </div>
      </header>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="space-y-8">
          <Legs booking={booking} />
          <Passengers booking={booking} />
          <p className="text-xs text-navy/60">
            You accepted the airline policies on the previous step. They are also on the{" "}
            <Link className="underline underline-offset-2 hover:text-magenta" href={`/checkout/flight/${booking.id}/policies`}>
              checkout policies page
            </Link>
            .
          </p>
        </div>
        <div className="lg:sticky lg:top-24">
          <Receipt booking={booking}>
            <Link href={`/checkout/flight/${booking.id}/payment`} className={`${ui.primary} w-full justify-center`}>
              <span>Continue to payment</span>
            </Link>
            <Link href={`/flight-bookings/${booking.id}/passengers`} className={`${ui.ghost} mt-4 flex justify-center`}>
              Edit passengers or bags
            </Link>
          </Receipt>
        </div>
      </div>
    </div>
  );
}
