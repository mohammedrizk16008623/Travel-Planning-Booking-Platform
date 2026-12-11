"use client";

// PAY-01: the payment page the check-out kiosk hands over to once the card is
// on its reader (JourneyKiosk.tsx). It opens a payment for the held booking
// (POST /api/payments) and takes the card with Stripe's form. Sent, or back
// from the bank's own check (3-D Secure), the traveller goes back to the
// kiosk with the payment's id, where the kiosk waits for the backend's
// confirmation (the verified webhook) and prints the pass. The backend
// checks the hold and the amount again; nothing here decides a payment.
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

import type { PaymentSession } from "@/features/payments/types";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";

import { HoldTimer } from "../components/HoldTimer";
import { money, plural } from "../format";
import type { FlightBookingDetail } from "../types";
import { ui } from "../ui";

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

/** Back to the kiosk, with the payment's id when there is one */
function kioskUrl(bookingId: string, paymentId?: string) {
  const q = new URLSearchParams({ booking: bookingId });
  if (paymentId) q.set("payment_id", paymentId);
  return `/flight-bookings/new?${q}`;
}

// The payment opened for each booking on this page. Coming back to the card
// screen resumes it (POST /payments/:id/retry) instead of asking for a second
// payment, which the backend refuses while the first is still open
const openedPayments = new Map<string, string>();

/** The page's payment id (?payment_id=, after a bank check) or the one opened here */
function knownPayment(bookingId: string): string | null {
  const fromUrl = new URLSearchParams(window.location.search).get("payment_id");
  return openedPayments.get(bookingId) ?? (fromUrl && /^[a-f\d]{24}$/i.test(fromUrl) ? fromUrl : null);
}

export function PayStep({ booking }: { booking: FlightBookingDetail }) {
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
  const total = money(booking.price.totalPrice, booking.price.currency);
  const first = booking.segments[0];
  const back = booking.segments[1];

  // One payment for the held booking (once, even when React runs effects
  // twice): the open one resumed when there is one, else a new one
  useEffect(() => {
    if (!stripePromise || opened.current) return;
    opened.current = true;
    const create = () => api<PaymentSession>("/payments", { method: "POST", body: { bookingType: "flight", bookingId: booking.id } });
    const known = knownPayment(booking.id);
    const open = known
      ? api<PaymentSession>(`/payments/${encodeURIComponent(known)}/retry`, { method: "POST" }).catch(create)
      : create();
    open
      .then((created) => {
        if (!created.clientSecret || !created.paymentId) throw new Error("Incomplete payment information was returned.");
        openedPayments.set(booking.id, created.paymentId);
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
  }, [booking.id]);

  return (
    <div className="grid gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] md:items-start">
      <section className="panel bg-cream-light p-5 sm:p-7" aria-label="Card">
        <p className={ui.kicker}>Pay by card</p>
        <h1 className={ui.title}>Your card</h1>
        <div className="mt-6">
          {!stripePromise ? (
            <div className="space-y-4">
              <p className={ui.note}>Card payments are not set up on this computer. The check-out page can take the payment instead.</p>
              <Link href={`/checkout/flight/${booking.id}/payment`} className={ui.secondary}>
                Go to the check-out page
              </Link>
            </div>
          ) : error ? (
            <p role="alert" className={ui.error}>
              {error}
            </p>
          ) : session ? (
            <Elements stripe={stripePromise} options={{ clientSecret: session.clientSecret, appearance: APPEARANCE }}>
              <CardForm bookingId={booking.id} paymentId={session.paymentId} total={total} />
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

      <aside className="panel bg-cream p-5 sm:p-6" aria-label="Trip">
        <p className={ui.kicker}>The trip</p>
        <p className="font-display text-3xl font-extrabold italic tracking-[-0.03em] text-navy">
          {first.origin.iata} <span className="text-magenta" aria-hidden>→</span>
          <span className="sr-only">to</span> {first.destination.iata}
          {back && <span className="text-navy/60"> and back</span>}
        </p>
        <p className="mt-1 text-sm text-navy/70">
          {first.flightNumber}
          {back ? `, ${back.flightNumber}` : ""} · {first.cabinClass} · {plural(booking.passengers.length, "passenger")}
        </p>
        <p className={`${ui.stat} mt-5`}>{total}</p>
        {booking.holdExpiresAt && (
          <div className="mt-4">
            <HoldTimer expiresAt={booking.holdExpiresAt} />
          </div>
        )}
        <Link href={kioskUrl(booking.id)} className={`${ui.ghost} mt-6 inline-flex`}>
          Back to the kiosk
        </Link>
      </aside>
    </div>
  );
}

/** Stripe's card form; once sent, back to the kiosk to wait for the bank */
function CardForm({ bookingId, paymentId, total }: { bookingId: string; paymentId: string; total: string }) {
  const stripe = useStripe();
  const elements = useElements();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [broken, setBroken] = useState<string | null>(null);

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
    setBusy(true);
    setError(null);
    const backTo = kioskUrl(bookingId, paymentId);
    try {
      // A bank that wants its own check (3-D Secure) sends the traveller back to the kiosk itself
      const result = await stripe.confirmPayment({
        elements,
        confirmParams: { return_url: new URL(backTo, window.location.origin).toString() },
        redirect: "if_required",
      });
      if (result.error) {
        setError(result.error.message ?? "The card was not accepted. Check the details and try again.");
        setBusy(false);
      } else router.replace(backTo);
    } catch {
      setError("Stripe could not be reached. Try again.");
      setBusy(false);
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
          <Link href={`/checkout/flight/${bookingId}/payment`} className={ui.ghost}>
            Or pay on the check-out page
          </Link>
        </div>
      )}
      {error && (
        <p role="alert" className={ui.error}>
          {error}
        </p>
      )}
      <button type="submit" className="btn-slant" disabled={!stripe || !ready || busy}>
        <span>{busy ? "Paying…" : `Pay ${total}`}</span>
      </button>
    </form>
  );
}
