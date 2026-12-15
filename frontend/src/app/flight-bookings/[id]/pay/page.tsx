import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Empty, ErrorNote, Loading } from "@/features/flight-bookings/components/parts";
import { PayStep } from "@/features/flight-bookings/journey/PayStep";
import { holdOpen, loadBooking } from "@/features/flight-bookings/server";
import { ui } from "@/features/flight-bookings/ui";

export const metadata = { title: "Pay for your flight" };

type Params = Promise<{ id: string }>;

/**
 * PAY-01: the card payment the booking journey's kiosk hands over to
 * (/flight-bookings/new). Paid, it goes back to the kiosk, which prints the
 * boarding pass once the backend has confirmed the booking (FLT-23).
 */
export default function PayPage({ params }: { params: Params }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<Loading label="Opening the payment" />}>
        <Pay params={params} />
      </Suspense>
    </main>
  );
}

async function Pay({ params }: { params: Params }) {
  const { id } = await params;
  const loaded = await loadBooking(id, "/pay");
  if ("error" in loaded) return <ErrorNote message={loaded.error} back={{ href: "/flight-bookings", label: "My flights" }} />;
  const { booking } = loaded;
  if (booking.status === "Confirmed") redirect(`/flight-bookings/${booking.id}/confirmation`);
  if (!holdOpen(booking)) {
    return (
      <Empty page title="This hold has run out">
        <p className={ui.muted}>Seats are kept for 10 minutes. If you submitted payment, check the booking status before starting again.</p>
        <Link href={`/flight-bookings/${booking.id}`} className={ui.secondary}>
          View the booking
        </Link>
      </Empty>
    );
  }
  // Passenger details come first, in the journey
  if (!booking.detailsSubmittedAt) redirect(`/flight-bookings/new?booking=${booking.id}`);
  return <PayStep booking={booking} />;
}
