
"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Elements } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";

import type {
  BookingPolicies,
  BookingType,
} from "@/features/booking-policies/types";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { contrailUi as ui } from "@/features/platform/contrail-ui";

import { StripePaymentForm } from "./StripePaymentForm";
import type {
  PaymentDetails,
  PaymentSession,
} from "./types";
import {
  canStartPayment,
  formatPaymentAmount,
  paymentAfterCard,
  paymentConfirmed,
  paymentNeedsAttention,
  paymentRefundedInstead,
  refundStatusText,
} from "./types";

const publishableKey =
  process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";

const stripePromise = publishableKey.startsWith("pk_test_")
  ? loadStripe(publishableKey)
  : null;

interface Props {
  bookingType: BookingType;
  bookingId: string;
}

/** Stripe's answer to a card, out of the address before another is tried */
function forgetCardAnswer(url: URL) {
  for (const name of [
    "redirect_status",
    "payment_intent",
    "payment_intent_client_secret",
  ])
    url.searchParams.delete(name);
}

export function PaymentCheckout({
  bookingType,
  bookingId,
}: Props) {
  const [policies, setPolicies] =
    useState<BookingPolicies | null>(null);
  const [session, setSession] =
    useState<PaymentSession | null>(null);
  const [latest, setPayment] =
    useState<PaymentDetails | null>(null);
  // Stripe took the card: see paymentAfterCard
  const [accepted, setAccepted] = useState(false);
  const payment = latest && paymentAfterCard(latest, accepted);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(0);

  const requestPending = useRef(false);

  const policyPath =
    `/bookings/${bookingType}/${encodeURIComponent(bookingId)}/policies`;

  const policyUrl =
    `/checkout/${bookingType}/${bookingId}/policies`;

  const bookingUrl =
    bookingType === "hotel"
      ? `/hotel-bookings/${bookingId}`
      : `/flight-bookings/${bookingId}/confirmation`;

  const refreshPayment = useCallback(
    async (paymentId: string) => {
      const current = await api<PaymentDetails>(
        `/payments/${encodeURIComponent(paymentId)}`,
      );

      if (
        current.bookingType !== bookingType ||
        current.bookingId.toLowerCase() !== bookingId.toLowerCase()
      ) {
        throw new Error("Payment does not belong to this booking.");
      }

      setPayment(current);
      return current;
    },
    [bookingType, bookingId],
  );

  useEffect(() => {
    let active = true;

    async function initialize() {
      try {
        const current =
          await api<BookingPolicies>(policyPath);

        if (!active) return;

        if (
          current.bookingType !== bookingType ||
          current.bookingId.toLowerCase() !== bookingId.toLowerCase()
        ) {
          throw new Error("Unexpected booking response.");
        }

        setPolicies(current);

        const params = new URLSearchParams(
          window.location.search,
        );

        const paymentId = params.get("payment_id");

        if (
          paymentId &&
          /^[0-9a-fA-F]{24}$/.test(paymentId)
        ) {
          const existing = await api<PaymentDetails>(
            `/payments/${encodeURIComponent(paymentId)}`,
          );

          if (!active) return;

          if (
            existing.bookingType !== bookingType ||
            existing.bookingId.toLowerCase() !== bookingId.toLowerCase()
          ) {
            throw new Error(
              "The payment does not match this booking.",
            );
          }

          setPayment(existing);

          const returnedFromStripe =
            params.has("payment_intent") ||
            params.has("redirect_status");

          setSubmitted(
            returnedFromStripe ||
            existing.status === "succeeded",
          );
          setAccepted(
            params.get("redirect_status") === "succeeded",
          );
        }
      } catch (cause) {
        if (active) setError(errorMessage(cause));
      } finally {
        if (active) setLoading(false);
      }
    }

    void initialize();

    return () => {
      active = false;
    };
  }, [policyPath, bookingType, bookingId]);

  useEffect(() => {
    const tick = () => setNow(Date.now());

    tick();

    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  const cardFormOpen = session !== null;
  const trackedPaymentId = payment?.paymentId;
  const trackedStatus = payment?.status;
  const trackedConfirmation = payment?.bookingConfirmationStatus;
  const trackedRefund = payment?.refundStatus;

  useEffect(() => {
    // Follow the payment whenever the card form is not open: after a card was
    // sent, and on a payment this page was reopened on
    if ((!submitted && cardFormOpen) || !trackedPaymentId) return;

    if (
      (trackedStatus === "succeeded" &&
        trackedConfirmation === "confirmed") ||
      // Refunded instead of confirmed: nothing more to wait for, unless the
      // refund itself is still under way
      (trackedStatus === "succeeded" &&
        (trackedRefund === "succeeded" ||
          trackedRefund === "failed" ||
          trackedRefund === "reconciliation_required")) ||
      trackedStatus === "failed" ||
      trackedStatus === "canceled" ||
      trackedStatus === "reconciliation_required" ||
      trackedStatus === "reconciling"
    ) {
      return;
    }

    const timer = setInterval(() => {
      void refreshPayment(trackedPaymentId).catch(() => {
        // An unreachable server is not proof of payment failure.
      });
    }, 3000);

    return () => clearInterval(timer);
  }, [
    submitted,
    cardFormOpen,
    trackedPaymentId,
    trackedStatus,
    trackedConfirmation,
    trackedRefund,
    refreshPayment,
  ]);

  async function startPayment() {
    if (
      requestPending.current ||
      busy ||
      !policies ||
      !canStartPayment(policies, Date.now()) ||
      !stripePromise
    ) {
      return;
    }

    requestPending.current = true;
    setBusy(true);
    setError("");

    try {
      const current =
        await api<BookingPolicies>(policyPath);

      setPolicies(current);

      if (!canStartPayment(current, Date.now())) {
        setError(
          "This booking is no longer eligible for payment.",
        );
        return;
      }

      const created = await api<PaymentSession>(
        "/payments",
        {
          method: "POST",
          body: { bookingType, bookingId },
        },
      );

      if (
        !created.paymentId ||
        !created.clientSecret ||
        !created.paymentIntentId
      ) {
        throw new Error(
          "Incomplete payment information was returned.",
        );
      }

      const url = new URL(window.location.href);
      url.searchParams.set(
        "payment_id",
        created.paymentId,
      );

      // Never place the client secret in the URL.
      forgetCardAnswer(url);
      window.history.replaceState(
        null,
        "",
        url.toString(),
      );

      setSession(created);
      await refreshPayment(created.paymentId);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      requestPending.current = false;
      setBusy(false);
    }
  }

  async function retryPayment() {
    if (
      requestPending.current ||
      busy ||
      !payment ||
      !policies ||
      !canStartPayment(policies, Date.now())
    ) {
      return;
    }

    requestPending.current = true;
    setBusy(true);
    setError("");

    try {
      const retried = await api<PaymentSession>(
        `/payments/${encodeURIComponent(payment.paymentId)}/retry`,
        { method: "POST" },
      );

      if (
        !retried.clientSecret ||
        !retried.paymentIntentId ||
        retried.paymentId !== payment.paymentId
      ) {
        throw new Error(
          "The payment cannot currently be retried.",
        );
      }

      // A new card: Stripe's answer to the last one no longer holds
      const url = new URL(window.location.href);
      forgetCardAnswer(url);
      window.history.replaceState(null, "", url.toString());

      setSession(retried);
      setSubmitted(false);
      setAccepted(false);
      await refreshPayment(retried.paymentId);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      requestPending.current = false;
      setBusy(false);
    }
  }

  async function manualRefresh() {
    if (!payment || busy) return;

    setBusy(true);
    setError("");

    try {
      await refreshPayment(payment.paymentId);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const eligible =
    policies !== null &&
    now > 0 &&
    canStartPayment(policies, now);

  const remaining =
    policies?.holdExpiresAt && now > 0
      ? Math.max(
          0,
          Math.ceil(
            (Date.parse(policies.holdExpiresAt) - now) /
              1000,
          ),
        )
      : 0;

  const confirmed =
    payment !== null && paymentConfirmed(payment);

  // Paid and confirmed, then cancelled (PAY-03): the payment still says
  // confirmed, the booking does not
  const cancelled = policies?.status === "Cancelled";

  const requiresReview =
    policies !== null && !policies.accepted;

  return (
    <div className="space-y-6">
      {loading && (
        <p role="status" className={ui.muted}>
          Loading checkout...
        </p>
      )}

      {error && (
        <p role="alert" className={ui.error}>
          {error}
        </p>
      )}

      {!loading && policies && (
        <section className={`${ui.card} space-y-4`}>
          <div className="flex flex-wrap justify-between gap-4">
            <div>
              <h2 className={ui.subtitle}>
                Booking summary
              </h2>
              <p className="mt-2 capitalize">
                {bookingType} booking
              </p>
              <p className="break-all text-xs text-navy/60">
                {bookingId}
              </p>
            </div>

            <div className="text-right">
              <p className={ui.muted}>
                Hold remaining
              </p>
              <p role="timer" className="font-semibold">
                {Math.floor(remaining / 60)}:
                {String(remaining % 60).padStart(2, "0")}
              </p>
            </div>
          </div>

          {payment && (
            <div className="border-t border-navy/15 pt-4">
              <p className={ui.muted}>
                Payment amount
              </p>
              <p className="text-2xl font-bold">
                {formatPaymentAmount(
                  payment.amountMinor,
                  payment.currency,
                )}
              </p>
              <p className={ui.muted}>
                Payment status: {payment.status}
              </p>
            </div>
          )}
        </section>
      )}

      {!loading && confirmed && cancelled && (
        <section className={`${ui.card} space-y-4`}>
          <h2 className={ui.subtitle}>
            Booking cancelled
          </h2>

          <p role="status" className={ui.muted}>
            This booking was paid and then cancelled.
            Its page shows any refund.
          </p>

          <Link
            href={
              bookingType === "hotel"
                ? `/hotel-bookings/${bookingId}`
                : `/flight-bookings/${bookingId}`
            }
            className={ui.button}
          >
            View booking
          </Link>
        </section>
      )}

      {!loading && confirmed && !cancelled && (
        <section className={`${ui.card} space-y-4`}>
          <h2 className={ui.subtitle}>
            Booking confirmed
          </h2>

          <p role="status" className={ui.success}>
            Your payment succeeded and the server
            confirmed your booking.
          </p>

          <Link href={bookingUrl} className={ui.button}>
            View booking
          </Link>
        </section>
      )}

      {!loading && payment && !confirmed && (
        <section className={`${ui.card} space-y-4`}>
          <h2 className={ui.subtitle}>
            Payment status
          </h2>

          {paymentRefundedInstead(payment) ? (
            <p role="alert" className={ui.error}>
              Your booking could not be confirmed (its hold ran out before
              the payment arrived), so it was not booked.{" "}
              {refundStatusText(payment.refundStatus)}
            </p>
          ) : payment.status === "succeeded" ? (
            <p role="status" className={ui.success}>
              Payment received. Waiting for the server
              to confirm your booking.
            </p>
          ) : payment.status === "canceled" ? (
            <p role="alert" className={ui.error}>
              This payment has been canceled.
            </p>
          ) : paymentNeedsAttention(payment.status) ? (
            <p role="status" className={ui.error}>
              Payment status: {payment.status}.
              Your booking is not confirmed.
            </p>
          ) : submitted ? (
            <p role="status" className={ui.muted}>
              Checking the verified payment result.
              Please do not start another payment.
            </p>
          ) : null}

          <button
            type="button"
            className={ui.secondary}
            disabled={busy}
            onClick={() => void manualRefresh()}
          >
            Refresh payment status
          </button>
{!session &&
  eligible &&
  stripePromise &&
  (payment.status === "failed" ||
    (!submitted && payment.status === "processing")) && (

              <button
                type="button"
                className={ui.secondary}
                disabled={busy}
                onClick={() => void retryPayment()}
              >
                Resume or retry payment
              </button>
            )}
        </section>
      )}

      {!loading &&
        requiresReview &&
        !payment && (
          <section className={`${ui.card} space-y-4`}>
            <p role="alert" className={ui.error}>
              Accept the booking policies before paying.
            </p>

            <Link href={policyUrl} className={ui.button}>
              Review and accept policies
            </Link>
          </section>
        )}

      {!loading &&
        policies &&
        !eligible &&
        !payment &&
        !requiresReview && (
          <section className={ui.card}>
            <p role="alert" className={ui.error}>
              This booking cannot currently be paid.
              Its hold may have expired or its status
              may have changed.
            </p>
          </section>
        )}

      {!loading &&
        eligible &&
        !session &&
        !payment && (
          <section className={`${ui.card} space-y-4`}>
            {!stripePromise ? (
              <p role="alert" className={ui.error}>
                Stripe is not configured. Set the test
                publishable key in frontend/.env.local.
              </p>
            ) : (
              <button
                type="button"
                className={`${ui.button} w-full`}
                disabled={busy}
                onClick={() => void startPayment()}
              >
                {busy
                  ? "Preparing payment..."
                  : "Continue to secure payment"}
              </button>
            )}
          </section>
        )}

      {!loading &&
        session &&
        eligible &&
        !submitted &&
        stripePromise &&
        !confirmed && (
          <section className={`${ui.card} space-y-5`}>
            <h2 className={ui.subtitle}>
              Card and payment details
            </h2>

            <Elements
              key={session.paymentIntentId}
              stripe={stripePromise}
              options={{
                clientSecret: session.clientSecret,
                appearance: { theme: "stripe" },
              }}
            >
              <StripePaymentForm
                paymentId={session.paymentId}
                holdExpiresAt={
                  policies?.holdExpiresAt ?? null
                }
                onSubmitted={() => {
                  // Kept in the address, as Stripe's own return does, so
                  // a reload still waits for this card
                  const url = new URL(window.location.href);
                  url.searchParams.set(
                    "redirect_status",
                    "succeeded",
                  );
                  window.history.replaceState(
                    null,
                    "",
                    url.toString(),
                  );
                  setSession(null);
                  setSubmitted(true);
                  setAccepted(true);
                }}
                onError={setError}
              />
            </Elements>
          </section>
        )}
    </div>
  );
}
