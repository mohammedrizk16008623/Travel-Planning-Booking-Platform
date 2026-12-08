
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";

import { PolicyReview } from "@/features/booking-policies/PolicyReview";
import type { BookingPolicies } from "@/features/booking-policies/types";
import {
  isBookingId,
  isBookingType,
} from "@/features/booking-policies/types";

import { PlatformFrame, Loading } from "@/features/platform/components";
import {
  ApiError,
  errorMessage,
} from "@/features/platform/errors";
import {
  requireUser,
  serverApi,
} from "@/features/platform/server";
import { contrailUi as ui } from "@/features/platform/contrail-ui";

type Params = Promise<{
  type: string;
  bookingId: string;
}>;

export default function PoliciesPage({
  params,
}: {
  params: Params;
}) {
  return (
    <PlatformFrame>
      <main className={ui.page}>
        <Suspense fallback={<Loading />}>
          <AuthenticatedPolicies params={params} />
        </Suspense>
      </main>
    </PlatformFrame>
  );
}

async function AuthenticatedPolicies({
  params,
}: {
  params: Params;
}) {
  const { type, bookingId } = await params;

  if (!isBookingType(type) || !isBookingId(bookingId)) {
    notFound();
  }

  const returnTo =
    `/checkout/${type}/${bookingId}/policies`;

  await requireUser(returnTo, ["user"]);

  let policies: BookingPolicies;

  try {
    policies = await serverApi<BookingPolicies>(
      `/bookings/${type}/${bookingId}/policies`,
    );
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status === 404
    ) {
      notFound();
    }

    return (
      <section className={`${ui.card} space-y-4`}>
        <h1 className={ui.title}>
          Unable to load booking policies
        </h1>

        <p role="alert" className={ui.error}>
          {errorMessage(error)}
        </p>

        <Link href="/account" className={ui.secondary}>
          Back to my account
        </Link>
      </section>
    );
  }

  if (
    policies.bookingId !== bookingId ||
    policies.bookingType !== type
  ) {
    return (
      <p role="alert" className={ui.error}>
        The booking service returned an unexpected
        booking. Please contact support.
      </p>
    );
  }

  return (
    <PolicyReview
      bookingType={type}
      bookingId={bookingId}
      initialPolicies={policies}
    />
  );
}
