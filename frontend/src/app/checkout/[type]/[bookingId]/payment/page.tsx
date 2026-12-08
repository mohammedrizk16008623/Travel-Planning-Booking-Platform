
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";

import {
  isBookingId,
  isBookingType,
} from "@/features/booking-policies/types";

import { PaymentCheckout } from "@/features/payments/PaymentCheckout";
import {
  Loading,
  PlatformFrame,
} from "@/features/platform/components";
import { requireUser } from "@/features/platform/server";
import { contrailUi as ui } from "@/features/platform/contrail-ui";

type Params = Promise<{
  type: string;
  bookingId: string;
}>;

export default function PaymentPage({
  params,
}: {
  params: Params;
}) {
  return (
    <PlatformFrame>
      <main className={ui.page}>
        <Suspense fallback={<Loading />}>
          <ProtectedCheckout params={params} />
        </Suspense>
      </main>
    </PlatformFrame>
  );
}

async function ProtectedCheckout({
  params,
}: {
  params: Params;
}) {
  const { type, bookingId } = await params;

  if (!isBookingType(type) || !isBookingId(bookingId)) {
    notFound();
  }

  await requireUser(
    `/checkout/${type}/${bookingId}/payment`,
    ["user"],
  );

  return (
    <div className="space-y-6">
      <Link
        href={`/checkout/${type}/${bookingId}/policies`}
        className={ui.secondary}
      >
        Back to booking policies
      </Link>

      <header>
        <h1 className={ui.title}>
          Secure payment
        </h1>
        <p className={`${ui.muted} mt-3`}>
          Complete your booking using Stripe test mode.
        </p>
      </header>

      <PaymentCheckout
        bookingType={type}
        bookingId={bookingId}
      />
    </div>
  );
}
