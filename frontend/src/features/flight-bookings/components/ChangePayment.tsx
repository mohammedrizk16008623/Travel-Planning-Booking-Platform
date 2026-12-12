"use client";

// FLT-27, PAY-01: what happened to the payment of a flight change, after the
// card was sent. Asks the backend until it has applied the change (the
// verified webhook), refused the card, or sent the money back because the
// 10 minutes ran out first. Nothing here decides a payment.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { paymentAfterCard, paymentConfirmed, paymentRefundedInstead, refundStatusText, type PaymentDetails } from "@/features/payments/types";
import { api } from "@/features/platform/client";
import { ApiError } from "@/features/platform/errors";

import { ui } from "../ui";

const POLL_MS = 2500;
/** After this long, say that waiting here is not needed */
const SLOW_MS = 30_000;

export function ChangePaymentResult({ bookingId, paymentId, redirect }: { bookingId: string; paymentId: string; redirect: "succeeded" | "failed" | null }) {
  const router = useRouter();
  const [payment, setPayment] = useState<PaymentDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const booking = `/flight-bookings/${encodeURIComponent(bookingId)}`;

  const done = payment !== null && paymentConfirmed(payment);
  const refunded = payment !== null && paymentRefundedInstead(payment);
  const failed = payment !== null && (payment.status === "failed" || payment.status === "canceled");
  // A redirect may belong to an earlier card attempt. Only the matching
  // payment record can settle this change or enable a retry.
  const settled = done || failed || error !== null || (refunded && payment.refundStatus !== "pending");

  useEffect(() => {
    if (settled) return;
    let on = true;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      try {
        const found = await api<PaymentDetails>(`/payments/${encodeURIComponent(paymentId)}`);
        if (!on) return;
        if (found.paymentId !== paymentId || found.bookingType !== "flight_change" || found.bookingId !== bookingId) {
          setError("This payment is not for a change to this booking.");
          return;
        }
        setPayment(paymentAfterCard(found, redirect === "succeeded"));
      } catch (cause) {
        if (on && cause instanceof ApiError && cause.status === 404) {
          setError(cause.message);
          return;
        }
      }
      // Keep at most one request in flight, including on a slow connection.
      if (on) timer = setTimeout(look, POLL_MS);
    };
    void look();
    const late = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      on = false;
      clearTimeout(timer);
      clearTimeout(late);
    };
  }, [settled, paymentId, bookingId, redirect]);

  useEffect(() => {
    if (!done) return;
    router.replace(`${booking}#changes`);
    router.refresh();
  }, [done, booking, router]);

  const bookingLink = (
    <Link href={booking} className={ui.secondary}>
      View the booking
    </Link>
  );

  return (
    <section className="panel mx-auto max-w-2xl space-y-4 bg-cream-light p-6 sm:p-8" aria-labelledby="change-payment" aria-live="polite">
      <p className={ui.kicker}>Paying for your change</p>
      {error ? (
        <>
          <h1 id="change-payment" className={ui.title}>
            Payment not found
          </h1>
          <p role="alert" className={ui.error}>
            {error}
          </p>
          {bookingLink}
        </>
      ) : done ? (
        <>
          <h1 id="change-payment" className={ui.title}>
            Your flight is changed
          </h1>
          <p className={ui.muted}>Taking you to the booking.</p>
          {bookingLink}
        </>
      ) : refunded ? (
        <>
          <h1 id="change-payment" className={ui.title}>
            The change was not made
          </h1>
          <p>The payment arrived after the seats on the new flight were released, so you keep your original flight. {refundStatusText(payment.refundStatus)}</p>
          {bookingLink}
        </>
      ) : failed ? (
        <>
          <h1 id="change-payment" className={ui.title}>
            The payment did not go through
          </h1>
          <p>This payment failed or was cancelled. Check your booking before trying again while the new seats are held.</p>
          <div className="flex flex-wrap items-center gap-4">
            {/* A full load, so the card form starts again */}
            <a href={`${booking}/change/pay`} className="btn-slant">
              <span>Try again</span>
            </a>
            {bookingLink}
          </div>
        </>
      ) : (
        <>
          <h1 id="change-payment" className={ui.title}>
            Waiting for the bank
          </h1>
          <div role="status" className="space-y-3">
            <p className={ui.muted}>Your flight changes as soon as the payment is confirmed. This usually takes a few seconds.</p>
            <div aria-hidden className="h-2 animate-pulse bg-navy/15" />
            {slow && <p className={ui.note}>It is taking longer than usual. You can leave this page: the booking updates on its own, and you are refunded if the change cannot be made.</p>}
          </div>
          {slow && bookingLink}
        </>
      )}
    </section>
  );
}
