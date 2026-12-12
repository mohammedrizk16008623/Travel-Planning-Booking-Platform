"use client";

// PAY-01: one card payment with Stripe's own form, for a held booking
// (PayStep.tsx) or the fare difference of a flight change (FLT-27,
// components/ChangePayment.tsx). It opens the payment (POST /api/payments) or
// resumes the open one, and leaves for `backTo` once the card was sent; that
// page waits for the backend's own confirmation (the verified webhook). The
// backend checks the hold and the amount; nothing here decides a payment.
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";

import type { PaymentSession } from "@/features/payments/types";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";

import { ui } from "../ui";
import { holdOver, trackSubmission } from "./paymentReturn";

const KEY = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";
const stripePromise = KEY.startsWith("pk_test_") ? loadStripe(KEY) : null;

/** Stripe's form in Contrail's ink: navy on cream, square corners */
const APPEARANCE = {
  theme: "flat" as const,
  variables: { colorPrimary: "#2D3A73", colorText: "#2D3A73", borderRadius: "0px", fontFamily: "Manrope, system-ui, sans-serif" },
};

/** How long Stripe's form may take to come up before the page says so */
const FORM_WAIT_MS = 12000;

/** Why Stripe's form did not come up, in words the traveller can act on */
function loadProblem(message?: string) {
  if (message && /no such payment_?intent|similar object exists|does not match any associated paymentintent/i.test(message))
    return "The card form could not open this payment: the site's Stripe publishable key belongs to a different Stripe account (or mode) than the server's secret key. Use the matching pk_test key in frontend/.env.local and restart the dev server.";
  return message ?? "Stripe's card form did not load.";
}

/** What a payment is for, as POST /api/payments names it */
export type CardPaymentType = "flight" | "flight_change";

// The payment opened for each booking or change on this page. Coming back to the card
// screen resumes it (POST /payments/:id/retry) instead of asking for a second
// payment, which the backend refuses while the first is still open
const openedPayments = new Map<string, string>();

/** The page's payment id (?payment_id=, after a bank check) or the one opened here */
function knownPayment(key: string): string | null {
  const fromUrl = new URLSearchParams(window.location.search).get("payment_id");
  return openedPayments.get(key) ?? (fromUrl && /^[a-f\d]{24}$/i.test(fromUrl) ? fromUrl : null);
}

export function CardPayment({
  bookingType,
  bookingId,
  total,
  expiresAt,
  backTo,
  checkoutHref,
}: {
  bookingType: CardPaymentType;
  bookingId: string;
  total: string;
  /** When the seats' hold ends (FLT-22): no card is sent after it */
  expiresAt: string | null;
  /** Where to wait for the confirmation; the payment's id is added to it */
  backTo: string;
  /** The plain check-out page, for a payment that has one */
  checkoutHref?: string;
}) {
  const [session, setSession] = useState<PaymentSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const opened = useRef(false);

  // Stripe's script itself (js.stripe.com): a blocker can stop it
  useEffect(() => {
    if (!stripePromise) return;
    let on = true;
    stripePromise.then(
      (stripe) => on && !stripe && setError("Stripe's script did not load."),
      () => on && setError("Stripe's script (js.stripe.com) could not load. An ad or tracker blocker may be stopping it: allow it for this site and reload."),
    );
    return () => {
      on = false;
    };
  }, []);

  // One payment for the hold (once, even when React runs effects
  // twice): the open one resumed when there is one, else a new one
  useEffect(() => {
    if (!stripePromise || opened.current) return;
    opened.current = true;
    const create = () => api<PaymentSession>("/payments", { method: "POST", body: { bookingType, bookingId } });
    const known = knownPayment(`${bookingType}:${bookingId}`);
    const open = known
      ? api<PaymentSession>(`/payments/${encodeURIComponent(known)}/retry`, { method: "POST" }).catch(create)
      : create();
    open
      .then((created) => {
        if (!created.clientSecret || !created.paymentId) throw new Error("Incomplete payment information was returned.");
        openedPayments.set(`${bookingType}:${bookingId}`, created.paymentId);
        // PAY-01: keep the id in the address too, so a hard reload resumes
        // this payment instead of asking for a second one (refused with 409)
        const url = new URL(window.location.href);
        if (url.searchParams.get("payment_id") !== created.paymentId) {
          url.searchParams.set("payment_id", created.paymentId);
          window.history.replaceState(window.history.state, "", url);
        }
        setSession(created);
      })
      .catch((cause) => setError(errorMessage(cause)));
  }, [bookingType, bookingId]);

  return (
    <section className="panel bg-cream-light p-5 sm:p-7" aria-label="Card">
      <p className={ui.kicker}>Pay by card</p>
      <h1 className={ui.title}>Your card</h1>
      <div className="mt-6">
        {!stripePromise ? (
          <div className="space-y-4">
            <p className={ui.note}>Card payments are not set up on this computer. {checkoutHref ? "The check-out page can take the payment instead." : "Nothing was charged."}</p>
            {checkoutHref && (
              <Link href={checkoutHref} className={ui.secondary}>
                Go to the check-out page
              </Link>
            )}
          </div>
        ) : error ? (
          <p role="alert" className={ui.error}>
            {error}
          </p>
        ) : session ? (
          <Elements stripe={stripePromise} options={{ clientSecret: session.clientSecret, appearance: APPEARANCE }}>
            <CardForm bookingId={bookingId} paymentId={session.paymentId} total={total} expiresAt={expiresAt} backTo={backTo} checkoutHref={checkoutHref} />
          </Elements>
        ) : (
          <div role="status" aria-label="Opening the card form" className="space-y-3">
            <div className="h-11 animate-pulse bg-navy/10" />
            <div className="h-11 w-2/3 animate-pulse bg-navy/10" />
          </div>
        )}
      </div>
      <p className="mt-6 text-xs text-navy/60">Card details go straight to Stripe; this site never sees them.</p>
    </section>
  );
}

/** Stripe's card form; once sent, on to the page that waits for the bank */
function CardForm({
  bookingId,
  paymentId,
  total,
  expiresAt,
  backTo,
  checkoutHref,
}: {
  bookingId: string;
  paymentId: string;
  total: string;
  expiresAt: string | null;
  backTo: string;
  checkoutHref?: string;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  const [out, setOut] = useState(false);

  // FLT-22: the form closes with the hold
  useEffect(() => {
    const tick = () => setOut(holdOver(expiresAt));
    tick();
    const clock = setInterval(tick, 1_000);
    return () => clearInterval(clock);
  }, [expiresAt]);

  // Still nothing after a while: say so rather than show an empty box
  useEffect(() => {
    if (ready || broken) return;
    const late = setTimeout(
      () => setBroken("Stripe's card form is taking too long. Check the connection (and any blocker for js.stripe.com), then reload."),
      FORM_WAIT_MS,
    );
    return () => clearTimeout(late);
  }, [ready, broken]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!stripe || !elements || busy) return;
    if (holdOver(expiresAt)) {
      setOut(true);
      return;
    }
    setBusy(true);
    setError(null);
    const next = new URL(backTo, window.location.origin);
    next.searchParams.set("payment_id", paymentId);
    trackSubmission(bookingId, paymentId);
    try {
      // A bank that wants its own check (3-D Secure) sends the traveller on itself
      const result = await stripe.confirmPayment({
        elements,
        confirmParams: { return_url: next.toString() },
        redirect: "if_required",
      });
      if (result.error) {
        trackSubmission(bookingId, null);
        setError(result.error.message ?? "The card was not accepted. Check the details and try again.");
        setBusy(false);
      } else {
        // As Stripe's own return says it: the card was taken (paymentAfterCard)
        next.searchParams.set("redirect_status", "succeeded");
        // A fresh server read avoids restoring the pre-payment page from
        // Next's route cache. Stripe redirects use this same URL.
        window.location.replace(next);
      }
    } catch {
      // Losing the response doesn't tell us whether the charge went through
      window.location.replace(next);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <PaymentElement
        onReady={() => {
          setReady(true);
          setBroken(null);
        }}
        onLoadError={(event) => setBroken(loadProblem(event.error.message))}
        options={{ layout: "tabs" }}
      />
      {broken && !ready && (
        <div className="space-y-3">
          <p role="alert" className={ui.error}>
            {broken}
          </p>
          {checkoutHref && (
            <Link href={checkoutHref} className={ui.ghost}>
              Or pay on the check-out page
            </Link>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className={ui.error}>
          {error}
        </p>
      )}
      {out && !busy && (
        <p role="alert" className={ui.error}>
          The hold on your seats has run out, so this payment is closed.
        </p>
      )}
      <button type="submit" className="btn-slant" disabled={!stripe || !ready || busy || out}>
        <span>{busy ? "Paying…" : `Pay ${total}`}</span>
      </button>
    </form>
  );
}
