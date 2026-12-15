import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { isBookingId, isBookingType } from "@/features/booking-policies/types";
import { CheckoutSummary } from "@/features/payments/CheckoutSummary";
import { PaymentCheckout } from "@/features/payments/PaymentCheckout";
import { Loading } from "@/features/platform/components";
import { contrailUi as ui } from "@/features/platform/contrail-ui";
import { requireUser } from "@/features/platform/server";

export const metadata = { title: "Payment" };

type Params = Promise<{ type: string; bookingId: string }>;

/** PAY-01: pay for a held booking by card, next to what is being paid for. */
export default function PaymentPage({ params }: { params: Params }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<Loading />}>
        <ProtectedCheckout params={params} />
      </Suspense>
    </main>
  );
}

async function ProtectedCheckout({ params }: { params: Params }) {
  const { type, bookingId } = await params;
  if (!isBookingType(type) || !isBookingId(bookingId)) notFound();
  await requireUser(`/checkout/${type}/${bookingId}/payment`, ["user"]);

  return (
    <div className="space-y-6">
      <Link href={type === "hotel" ? `/hotel-bookings/${bookingId}` : `/flight-bookings/${bookingId}`} className="btn-slant-ghost text-sm">
        ← Back to the {type === "hotel" ? "reservation" : "booking"}
      </Link>
      <h1 className={ui.title}>Payment</h1>
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
        <PaymentCheckout bookingType={type} bookingId={bookingId} />
        <Suspense fallback={null}>
          <CheckoutSummary bookingType={type} bookingId={bookingId} />
        </Suspense>
      </div>
    </div>
  );
}
