
"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Elements } from "@stripe/react-stripe-js";

import type {
  BookingPolicies,
  BookingType,
} from "@/features/booking-policies/types";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { contrailUi as ui } from "@/features/platform/contrail-ui";

import { cardAppearance, cardFonts, stripePromise } from "./stripe";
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

  // The card form opens by itself: for a hold with no payment yet, or on
  // coming back to one whose card was never sent. A refused or cancelled
  // payment waits for the traveller to choose to try again.
  const unsent =
    !session && !submitted && !busy && !error && eligible && stripePromise !== null;
  const opensNew = unsent && !loading && !payment;
  const resumes =
    unsent &&
    !loading &&
    (payment?.status === "processing" || payment?.status === "pending");
  const openedOnce = useRef(false);
  useEffect(() => {
    if (openedOnce.current || !(opensNew || resumes)) return;
    openedOnce.current = true;
    const open = opensNew ? startPayment : retryPayment;
    // (Not inside the effect itself: it sets state before it waits)
    void Promise.resolve().then(open);
  });

  const requiresReview =
    policies !== null && !policies.accepted;

  const bookingPage =
    bookingType === "hotel"
      ? `/hotel-bookings/${bookingId}`
      : `/flight-bookings/${bookingId}`;

  return (
    <div className="space-y-5">
      {error && (
        <div role="alert" className={ui.error}>
          <p>{error}</p>
          {!session && !payment && eligible && (
            <button type="button" className={`${ui.secondary} mt-3`} disabled={busy} onClick={() => void startPayment()}>
              Try again
            </button>
          )}
        </div>
      )}

      {confirmed ? (
        <section className={`${ui.card} space-y-4`}>
          <h2 className={ui.subtitle}>{cancelled ? "Booking cancelled" : "Booking confirmed"}</h2>
          <p role="status" className={cancelled ? ui.muted : ui.success}>
            {cancelled
              ? "This booking was paid and then cancelled. Its page shows any refund."
              : "Your payment went through and your booking is confirmed."}
          </p>
          <Link href={cancelled ? bookingPage : bookingUrl} className="btn-slant text-sm">
            <span>View booking</span>
          </Link>
        </section>
      ) : requiresReview && !payment ? (
        <section className={`${ui.card} space-y-4`}>
          <p role="alert" className={ui.error}>Accept the booking policies before paying.</p>
          <Link href={policyUrl} className="btn-slant text-sm"><span>Review the policies</span></Link>
        </section>
      ) : payment && (submitted || paymentNeedsAttention(payment.status) || payment.status === "canceled" || payment.status === "succeeded") && !session ? (
        <section className={`${ui.card} space-y-4`}>
          <h2 className={ui.subtitle}>
            {payment.status === "succeeded" ? "Payment received" : payment.status === "failed" ? "Payment declined" : payment.status === "canceled" ? "Payment closed" : "Checking your payment"}
          </h2>
          {paymentRefundedInstead(payment) ? (
            <p role="alert" className={ui.error}>
              Your booking could not be confirmed, because its hold ran out before the payment arrived.{" "}
              {refundStatusText(payment.refundStatus)}
            </p>
          ) : payment.status === "succeeded" ? (
            <p role="status" className={ui.success}>Confirming your booking. This page updates by itself.</p>
          ) : payment.status === "canceled" ? (
            <p role="alert" className={ui.error}>This payment was closed and nothing was charged.</p>
          ) : payment.status === "failed" ? (
            <p role="alert" className={ui.error}>The card was declined and nothing was charged. Your booking is not confirmed yet.</p>
          ) : paymentNeedsAttention(payment.status) ? (
            <p role="alert" className={ui.error}>We are still checking this payment with Stripe. Please don&apos;t pay again.</p>
          ) : (
            <p role="status" className={ui.muted}>Waiting for your bank. This page updates by itself, so please don&apos;t pay again.</p>
          )}
          <div className="flex flex-wrap gap-3">
            {payment.status === "failed" && eligible && stripePromise && (
              <button type="button" className="btn-slant text-sm" disabled={busy} onClick={() => void retryPayment()}>
                <span>Try another card</span>
              </button>
            )}
            <button type="button" className={ui.secondary} disabled={busy} onClick={() => void manualRefresh()}>
              Check again
            </button>
          </div>
        </section>
      ) : !loading && policies && !eligible && now > 0 ? (
        <section className={`${ui.card} space-y-4`}>
          <p role="alert" className={ui.error}>
            {policies.status === "Pending Payment"
              ? "The 10-minute hold ran out, so this booking can no longer be paid. Nothing was charged."
              : `This booking is ${policies.status.toLowerCase()}, so there is nothing to pay.`}
          </p>
          <Link href={bookingPage} className={ui.secondary}>View booking</Link>
        </section>
      ) : !stripePromise ? (
        <p role="alert" className={ui.error}>
          Stripe is not configured. Set the test publishable key in frontend/.env.local.
        </p>
      ) : (
        <section className={`${ui.card} space-y-5`} aria-busy={!session}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h2 className={ui.subtitle}>Your card</h2>
            {eligible && (
              <p className={ui.muted}>
                {bookingType === "hotel" ? "Rooms" : "Seats"} held for{" "}
                <span role="timer" className="font-bold tabular-nums text-navy">
                  {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}
                </span>
              </p>
            )}
          </div>
          {session && !submitted ? (
            <Elements
              key={session.paymentIntentId}
              stripe={stripePromise}
              options={{ clientSecret: session.clientSecret, appearance: cardAppearance, fonts: cardFonts }}
            >
              <StripePaymentForm
                paymentId={session.paymentId}
                amount={payment ? formatPaymentAmount(payment.amountMinor, payment.currency) : ""}
                holdExpiresAt={policies?.holdExpiresAt ?? null}
                onSubmitted={() => {
                  // Kept in the address, as Stripe's own return does, so
                  // a reload still waits for this card
                  const url = new URL(window.location.href);
                  url.searchParams.set("redirect_status", "succeeded");
                  window.history.replaceState(null, "", url.toString());
                  setSession(null);
                  setSubmitted(true);
                  setAccepted(true);
                }}
                onError={setError}
              />
            </Elements>
          ) : (
            <div role="status" aria-label="Opening the card form" className="space-y-4">
              <div className="h-12 animate-pulse bg-navy/10" />
              <div className="grid grid-cols-2 gap-4">
                <div className="h-12 animate-pulse bg-navy/10" />
                <div className="h-12 animate-pulse bg-navy/10" />
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
