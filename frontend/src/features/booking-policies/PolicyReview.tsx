
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { contrailUi as ui } from "@/features/platform/contrail-ui";

import type {
  BookingPolicies,
  BookingType,
} from "./types";

import {
  canSubmitAcceptance,
  holdExpired,
} from "./types";

interface Props {
  bookingType: BookingType;
  bookingId: string;
  initialPolicies: BookingPolicies;
}

function HoldCountdown({ expiresAt, now }: {
  expiresAt: string | null;
  now: number | null;
}) {
  if (now === null) {
    return <p className={ui.muted}>Checking booking hold...</p>;
  }

  if (holdExpired(expiresAt, now)) {
    return (
      <p role="status" className="font-semibold text-magenta-deep">
        Booking hold expired
      </p>
    );
  }

  const remaining = Math.max(
    0,
    Math.ceil((Date.parse(expiresAt!) - now) / 1000),
  );

  const minutes = Math.floor(remaining / 60);
  const seconds = String(remaining % 60).padStart(2, "0");

  return (
    <p role="timer" className="font-semibold text-navy">
      {minutes}:{seconds} remaining
    </p>
  );
}

function HotelDetails({
  policies,
}: {
  policies: BookingPolicies;
}) {
  const hotel = policies.hotelPolicy;
  if (!hotel) return null;

  return (
    <section className={`${ui.card} space-y-6`}>
      <h2 className={ui.subtitle}>Hotel policies</h2>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="border-[1.5px] border-navy/20 bg-cream p-4">
          <p className={ui.muted}>Check-in time</p>
          <p className="mt-1 text-xl font-semibold">
            {hotel.checkInTime}
          </p>
        </div>

        <div className="border-[1.5px] border-navy/20 bg-cream p-4">
          <p className={ui.muted}>Check-out time</p>
          <p className="mt-1 text-xl font-semibold">
            {hotel.checkOutTime}
          </p>
        </div>
      </div>

      <div>
        <h3 className="mb-3 font-semibold">
          Cancellation and refund rules
        </h3>

        {hotel.cancellationTiers.length === 0 ? (
          <p className={ui.muted}>
            No refundable cancellation tiers have been
            published for this hotel.
          </p>
        ) : (
          <ul className="divide-y divide-navy/15 border-[1.5px] border-navy/20">
            {hotel.cancellationTiers.map((tier, index) => (
              <li
                key={`${tier.daysBeforeCheckIn}-${index}`}
                className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"
              >
                <span>
                  At least {tier.daysBeforeCheckIn} days
                  before check-in
                </span>

                <strong>
                  {tier.refundPercentage}% refund
                </strong>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className={ui.muted}>
        The applicable refund tier is determined by the
        cancellation time. The backend calculates the
        actual refund eligibility.
      </p>
    </section>
  );
}

function FlightDetails({
  policies,
}: {
  policies: BookingPolicies;
}) {
  const segments = policies.flightPolicies ?? [];

  return (
    <div className="space-y-4">
      {segments.map((segment, index) => (
        <section
          key={`${segment.flightNumber}-${index}`}
          className={`${ui.card} space-y-5`}
        >
          <div>
            <p className="text-[0.7rem] font-bold uppercase tracking-[0.14em] text-navy/60">
              Flight segment {index + 1}
            </p>

            <h2 className={ui.subtitle}>
              {segment.airlineName}
            </h2>

            <p className={ui.muted}>
              Flight {segment.flightNumber}
            </p>
          </div>

          <div>
            <h3 className="mb-3 font-semibold">
              Baggage allowance
            </h3>

            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <dt className={ui.muted}>Included bags</dt>
                <dd className="font-semibold">
                  {segment.baggage.includedBags}
                </dd>
              </div>

              <div>
                <dt className={ui.muted}>Maximum weight</dt>
                <dd className="font-semibold">
                  {segment.baggage.maxKgPerBag} kg per bag
                </dd>
              </div>

              <div>
                <dt className={ui.muted}>Extra bags allowed</dt>
                <dd className="font-semibold">
                  {segment.baggage.maxExtraBags}
                </dd>
              </div>

              <div>
                <dt className={ui.muted}>Extra bag charge</dt>
                <dd className="font-semibold">
                  {segment.baggage.extraBagPrice}
                </dd>
                <p className="text-xs text-navy/60">
                  Platform currency
                </p>
              </div>
            </dl>
          </div>

          <div>
            <h3 className="mb-3 font-semibold">
              Cancellation and refund rules
            </h3>

            {segment.cancellationTiers.length === 0 ? (
              <p className={ui.muted}>
                No refundable cancellation tiers have
                been listed for this segment.
              </p>
            ) : (
              <ul className="divide-y divide-navy/15 border-[1.5px] border-navy/20">
                {segment.cancellationTiers.map((tier, tierIndex) => (
                  <li
                    key={`${tier.hoursBeforeDeparture}-${tierIndex}`}
                    className="flex flex-wrap justify-between gap-3 p-4 text-sm"
                  >
                    <span>
                      At least {tier.hoursBeforeDeparture}
                      {" "}hours before departure
                    </span>
                    <strong>{tier.refundPercentage}% refund</strong>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

export function PolicyReview({
  bookingType,
  bookingId,
  initialPolicies,
}: Props) {
  const [policies, setPolicies] = useState(initialPolicies);
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [now, setNow] = useState<number | null>(null);

  const apiPath =
    `/bookings/${bookingType}/${encodeURIComponent(bookingId)}`;

  useEffect(() => {
    const tick = () => setNow(Date.now());

    tick();

    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, []);

  async function refreshPolicies() {
    if (saving || refreshing) return;

    setRefreshing(true);
    setError("");
    setChecked(false);

    try {
      const updated = await api<BookingPolicies>(
        `${apiPath}/policies`,
      );

      setPolicies(updated);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setRefreshing(false);
    }
  }

  const expired =
    now !== null &&
    holdExpired(policies.holdExpiresAt, now);

  const missingDetails =
    bookingType === "hotel"
      ? !policies.hotelPolicy
      : !policies.flightPolicies?.length;

  const canAccept =
    now !== null &&
    !saving &&
    !refreshing &&
    canSubmitAcceptance(policies, checked, now);

  async function acceptPolicies() {
    if (!canAccept) return;

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const updated = await api<BookingPolicies>(
        `${apiPath}/accept-policies`,
        {
          method: "POST",
          body:
            bookingType === "hotel" &&
            policies.policyVersion
              ? { policyVersion: policies.policyVersion }
              : {},
        },
      );

      setPolicies(updated);
      setChecked(false);

      if (!updated.accepted || !updated.acceptedAt) {
        setError(
          "The server did not confirm acceptance. " +
          "Please review the booking status.",
        );
        return;
      }

      setSuccess(
        "Your acceptance has been recorded successfully.",
      );
    } catch (cause) {
      setError(errorMessage(cause));
      setChecked(false);

      // In particular, 409 may mean that the hotel
      // updated its policies or the hold became invalid.
      try {
        const current = await api<BookingPolicies>(
          `${apiPath}/policies`,
        );
        setPolicies(current);
      } catch {
        // Keep the original submission error visible.
      }
    } finally {
      setSaving(false);
    }
  }

  const acceptedValid = policies.accepted;
  const returnPath =
    bookingType === "hotel"
      ? `/hotel-bookings/${bookingId}`
      : `/flight-bookings/${bookingId}`;


const paymentPath =
  `/checkout/${bookingType}/${bookingId}/payment`;

const paymentEligible =
  acceptedValid &&
  policies.status === "Pending Payment" &&
  !!policies.holdExpiresAt &&
  now !== null &&
  Date.parse(policies.holdExpiresAt) > now;


  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <p className="text-[0.7rem] font-bold uppercase tracking-[0.14em] text-navy/60">
          Checkout / Policy review
        </p>

        <h1 className={ui.title}>
          Review your booking policies
        </h1>

        <p className={ui.muted}>
          Please read the provider&apos;s policies carefully
          before completing your booking.
        </p>
      </header>

      <section
        className={`${ui.card} flex flex-wrap items-center justify-between gap-4`}
      >
        <div>
          <p className={ui.muted}>Booking type</p>
          <p className="font-semibold capitalize">
            {bookingType}
          </p>
          <p className="mt-1 break-all text-xs text-navy/60">
            ID: {bookingId}
          </p>
        </div>

        <div className="text-right">
          <p className={ui.muted}>Booking hold</p>
          <HoldCountdown
            expiresAt={policies.holdExpiresAt}
            now={now}
          />
        </div>
      </section>

      {bookingType === "hotel" ? (
        <HotelDetails policies={policies} />
      ) : (
        <FlightDetails policies={policies} />
      )}

      {error && (
        <div role="alert" className={ui.error}>
          {error}
        </div>
      )}

      {success && (
        <div role="status" className={ui.success}>
          {success}
        </div>
      )}

      <section className={`${ui.card} space-y-5`}>
        <h2 className={ui.subtitle}>
          Policy acceptance
        </h2>

        {acceptedValid ? (
          <div className="space-y-3">
            <p role="status" className={ui.success}>
              These policies have been accepted.
              {policies.acceptedAt &&
                ` Recorded on ${new Date(
                  policies.acceptedAt,
                ).toLocaleString()}.`}
            </p>
          <p className={ui.muted}>
            Your policy acceptance has been recorded.
            Continue to secure payment before the
            booking hold expires.
          </p>

{paymentEligible ? (
  <Link
    href={paymentPath}
    className={ui.button}
  >
    Continue to secure payment
  </Link>
) : (
  <p role="alert" className={ui.error}>
    This booking is no longer eligible for payment.
    Please check its status.
  </p>
)}

<Link
  href={returnPath}
  className={ui.secondary}
>
  Return to booking
</Link>

          </div>
        ) : (
          <>
            {expired && (
              <p role="alert" className={ui.error}>
                This booking hold has expired.
                Create a new booking hold before
                proceeding with payment.
              </p>
            )}

            {!expired && !policies.canAccept && (
              <p className="border-l-[3px] border-navy bg-cream p-4 text-sm text-navy">
                Acceptance is not available for this
                booking in its current state.
              </p>
            )}

            {missingDetails && (
              <p role="alert" className={ui.error}>
                The complete provider policies are
                unavailable. Acceptance is disabled.
              </p>
            )}

            <label className="flex items-start gap-3 border-[1.5px] border-navy/20 p-4">
              <input
                type="checkbox"
                checked={checked}
                onChange={(event) => {
                  setChecked(event.target.checked);
                  setError("");
                }}
                disabled={
                  saving ||
                  refreshing ||
                  !policies.canAccept ||
                  missingDetails ||
                  expired
                }
                className="mt-1 h-5 w-5 accent-magenta"
              />

                <span className="text-sm leading-6">
                I have reviewed and agree to the
                provider&apos;s cancellation, booking and
                applicable baggage policies.
                </span>
            </label>

            <button
              type="button"
              className={`${ui.button} w-full`}
              disabled={!canAccept}
              onClick={() => void acceptPolicies()}
            >
              {saving
                ? "Recording acceptance..."
                : "Accept policies"}
            </button>
          </>
        )}

        <button
          type="button"
          className={ui.secondary}
          disabled={saving || refreshing}
          onClick={() => void refreshPolicies()}
        >
          {refreshing
            ? "Refreshing..."
            : "Refresh booking policies"}
        </button>

        <p className={ui.muted}>
          Checking the box does not initiate payment.
          The backend records your acceptance and
          enforces it before PAY-01 can begin.
        </p>
      </section>
    </div>
  );
}
