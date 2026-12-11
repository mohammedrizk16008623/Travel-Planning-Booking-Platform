"use client";

// PAY-01 and FLT-23 at the end of the 3D journey. The terminal's window opens
// on the sky the plane just left, and the check-out kiosk stands in it with
// the booking on its screen. "Pay by card" slides a card into the kiosk's
// dark reader, the screen goes to "contacting bank" and Stripe's card form
// opens beside it. Once the backend has the verified webhook and the booking
// is confirmed, the kiosk beeps, says payment OK and prints the real
// boarding pass; the camera comes down to the slot and the passes, e-ticket
// and links appear below.
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";

import type { KioskLink } from "@/components/checkout/kioskRig";
import type { PassData, ScreenState } from "@/components/checkout/passArt";
import type { CabinId } from "@/components/scene/cabinShape";
import type { PaymentDetails, PaymentSession } from "@/features/payments/types";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";

import { BoardingPass } from "../components/BoardingPass";
import { HoldTimer } from "../components/HoldTimer";
import { TicketDownload } from "../components/TicketActions";
import { money, plural } from "../format";
import type { FlightBookingDetail, FlightConfirmation, FlightTicket } from "../types";
import { ui } from "../ui";

const KioskScene = dynamic(() => import("@/components/checkout/KioskScene"), { ssr: false });

const KEY = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";
const stripePromise = KEY.startsWith("pk_test_") ? loadStripe(KEY) : null;

const CABIN: Record<string, CabinId> = { Economy: "economy", "Premium Economy": "premium_economy", Business: "business", First: "first" };
const DAY = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

type Leg = FlightBookingDetail["segments"][number];

function passFrom(leg: Leg, name: string, ref: string, footer: string): PassData {
  const [y, m, d] = leg.departureLocal.date.split("-").map(Number);
  return {
    name: name.toUpperCase(),
    fromCode: leg.origin.iata,
    fromCity: leg.origin.city ?? leg.origin.name,
    toCode: leg.destination.iata,
    toCity: leg.destination.city ?? leg.destination.name,
    cabin: CABIN[leg.cabinClass] ?? "economy",
    seat: leg.seats.find((s) => s.passengerIndex === 0)?.seat ?? "ANY",
    flight: leg.flightNumber,
    date: DAY.format(new Date(Date.UTC(y, m - 1, d))).toUpperCase(),
    boards: leg.departureLocal.time,
    gate: "TBA",
    ref,
    footer,
  };
}

function leadName(names: string[]): string {
  return names.length > 1 ? `${names[0]} +${names.length - 1}` : (names[0] ?? "");
}

/** A short two-tone beep from the kiosk's speaker */
function beep() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [880, 1320].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.value = f;
      const at = ctx.currentTime + i * 0.13;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.08, at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.11);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.12);
    });
    setTimeout(() => void ctx.close(), 600);
  } catch {
    // No sound is fine
  }
}

const CARD_TITLE = "font-display text-2xl font-extrabold italic leading-tight tracking-tight text-navy sm:text-3xl";

type Phase = "review" | "card" | "stripe" | "waiting" | "printed" | "failed";

type Props = {
  booking: FlightBookingDetail;
  resumePayment: string | null;
  /** Pull back from the window as the room comes in (not after a reload) */
  zoom: boolean;
  /** The window, for the plane's scene to draw its sky into */
  windowRef: (el: HTMLDivElement | null) => void;
};

export function JourneyKiosk({ booking, resumePayment, zoom, windowRef }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const room = useRef<HTMLElement>(null);
  const glass = useRef<HTMLDivElement | null>(null);
  const payButton = useRef<HTMLButtonElement>(null);
  const done = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>(resumePayment ? "waiting" : "review");
  const [stage, setStage] = useState<ScreenState>(resumePayment ? "paying" : "idle");
  const [session, setSession] = useState<PaymentSession | null>(null);
  const [paymentId, setPaymentId] = useState<string | null>(resumePayment);
  const [ticket, setTicket] = useState<FlightTicket | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState(false);
  const names = booking.passengers.map((p) => `${p.firstName} ${p.lastName}`.trim());
  const total = money(booking.price.totalPrice, booking.price.currency);
  const first = booking.segments[0];

  const link = useRef<KioskLink>({
    stage: resumePayment ? "paying" : "idle",
    ready: true,
    data: passFrom(first, leadName(names), booking.bookingReference ?? "PENDING", "SHOW THE E-TICKET AT THE AIRPORT"),
    closer: false,
    form: { name: leadName(names), focus: null, hover: false, total, live: true },
    nameEl: null,
    payEl: null,
    waiting: !!resumePayment,
    readerEl: null,
    scrolled: () => 0,
    onStage: () => {},
    onCloser: () => {},
    onLow: () => {},
    onLive: () => {},
    pay: () => {},
    again: () => {},
    picture: () => null,
  });

  useEffect(() => {
    const l = link.current;
    l.onStage = setStage;
    l.onLive = () => setLive(true);
    l.payEl = payButton.current;
    // Its screen, until the pass prints; then down to the slot it comes out of
    l.scrolled = () => (l.stage === "printing" || l.stage === "take" || l.stage === "done" ? 0.55 : 0);
  }, []);

  // The room comes in as if the view had been the sky through its window all
  // along: it starts zoomed in until the window fills the wall's part of the
  // screen, then, once the kiosk is in (or has taken too long), pulls back
  // (journey.css) round the window's middle. The plane's scene gets the
  // window then, and shrinks the sky into it as it goes
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!zoom) return;
    const wait = setTimeout(() => setLate(true), 2500);
    return () => clearTimeout(wait);
  }, [zoom]);
  const pull = !zoom || live || late;
  useEffect(() => {
    if (!pull) return;
    windowRef(glass.current);
    if (room.current?.dataset.zoom === "wait") room.current.dataset.zoom = "pull";
    return () => windowRef(null);
  }, [pull, windowRef]);
  useLayoutEffect(() => {
    const el = room.current;
    const win = glass.current;
    if (!zoom || !el || !win) return;
    // Measured as laid out, unscaled (an effect run twice must not measure its own zoom)
    delete el.dataset.zoom;
    const box = el.getBoundingClientRect();
    const w = win.getBoundingClientRect();
    const wall = el.closest(".terminal-wall")?.getBoundingClientRect() ?? box;
    const [left, right] = [Math.max(wall.left, 0), Math.min(wall.right, window.innerWidth)];
    const [top, bottom] = [Math.max(wall.top, 0), Math.min(wall.bottom, window.innerHeight)];
    const [cx, cy] = [w.left + w.width / 2, w.top + w.height / 2];
    const from = 1.04 * Math.max((cx - left) / (w.width / 2), (right - cx) / (w.width / 2), (cy - top) / (w.height / 2), (bottom - cy) / (w.height / 2), 1);
    el.style.transformOrigin = `${(cx - box.left).toFixed(1)}px ${(cy - box.top).toFixed(1)}px`;
    el.style.setProperty("--zoom-from", from.toFixed(3));
    el.dataset.zoom = "wait";
  }, [zoom]);

  // Paid and confirmed: the real pass goes to the printer, with a beep
  const confirmed = useCallback(async () => {
    const result = await api<FlightConfirmation>(`/flight-bookings/${booking.id}/confirmation`);
    if (!result.ticket) return false;
    const t = result.ticket;
    const l = link.current;
    l.data = passFrom(t.flights[0], leadName(t.passengers.map((p) => p.name)), t.bookingReference, "SHOW THE E-TICKET AT THE AIRPORT");
    if (l.stage === "idle") l.pay();
    l.waiting = false;
    setTicket(t);
    setPhase("printed");
    beep();
    return true;
  }, [booking.id]);

  // While the bank answers, ask the backend every few seconds
  useEffect(() => {
    if (phase !== "waiting" || !paymentId) return;
    let stop = false;
    const look = async () => {
      try {
        const p = await api<PaymentDetails>(`/payments/${encodeURIComponent(paymentId)}`);
        if (stop) return;
        if (p.status === "succeeded" && p.bookingConfirmationStatus === "confirmed") await confirmed();
        else if (p.status === "failed" || p.status === "canceled") {
          setError("The bank turned the payment down. Nothing was charged; try another card.");
          link.current.waiting = false;
          link.current.again();
          setPhase("failed");
        }
      } catch {
        // An unreachable server is not proof of a failed payment
      }
    };
    void look();
    const timer = setInterval(() => void look(), 2500);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [phase, paymentId, confirmed]);

  // Printed: bring the passes into view once the paper is out
  useEffect(() => {
    if (stage === "take" && done.current) done.current.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [stage]);

  async function pay() {
    if (busy) return;
    if (!stripePromise) {
      setError("Card payments are not set up on this computer (NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY is missing).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api<PaymentSession>("/payments", { method: "POST", body: { bookingType: "flight", bookingId: booking.id } });
      if (!created.clientSecret || !created.paymentId) throw new Error("Incomplete payment information was returned.");
      const url = new URL(window.location.href);
      url.searchParams.set("payment_id", created.paymentId);
      window.history.replaceState(window.history.state, "", url.toString());
      setSession(created);
      setPaymentId(created.paymentId);
      // The card slides into the reader, then the screen starts talking to the bank
      setPhase("card");
      const l = link.current;
      l.waiting = true;
      setTimeout(() => {
        l.pay();
        setPhase("stripe");
      }, 1100);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const cancel = () => {
    link.current.waiting = false;
    link.current.again();
    setPhase("review");
  };

  const printed = stage === "take" || stage === "done";

  return (
    <div>
      <section ref={room} className="terminal-hall" aria-label="Check-out kiosk">
        {/* The terminal's glass wall. Its sky is clear: the plane's scene
            behind the page shows through it, over the apron and the
            terminal across it (the picture's own sky is clear too) */}
        <div className="hall-outside" aria-hidden>
          <div ref={glass} className="hall-sky" />
          {/* eslint-disable-next-line @next/next/no-img-element -- a fixed backdrop */}
          <img src="/art/home/arrival-airport.webp" width={1774} height={887} alt="" decoding="async" />
        </div>
        <div className="hall-frame" aria-hidden>
          <i />
          <i />
          <i />
          <i />
        </div>
        <div className="hall-floor" aria-hidden />

        {/* The kiosk, standing close by the glass */}
        <div className="terminal-kiosk">
          <div ref={host} className="absolute inset-0 touch-pan-y select-none">
            <KioskScene link={link} host={host} paused={false} />
          </div>
          {/* The screen's PAY BY CARD is drawn on it (passArt.ts); this is the
              real button, unseen, which the scene keeps over that picture */}
          <button
            ref={payButton}
            type="button"
            aria-label={phase === "failed" ? `Try another card: pay ${total}` : `Pay ${total} by card`}
            disabled={!live || busy || !(phase === "review" || phase === "failed")}
            onClick={pay}
            onFocus={() => (link.current.form.focus = "pay")}
            onBlur={() => (link.current.form.focus = null)}
            onPointerEnter={() => (link.current.form.hover = true)}
            onPointerLeave={() => (link.current.form.hover = false)}
            style={{ display: "none" }}
            className="absolute left-0 top-0 z-10 cursor-pointer border-0 bg-transparent p-0 outline-none disabled:cursor-default"
          />
          {/* The card, sliding into the kiosk's reader */}
          <div
            ref={(el) => {
              link.current.readerEl = el;
            }}
            className="pointer-events-none absolute left-0 top-0 z-10"
            aria-hidden
          >
            <span className={`pay-card ${phase === "card" || phase === "stripe" || phase === "waiting" ? "pay-card-in" : ""}`}>
              <i />
            </span>
          </div>
          <p role="status" className="sr-only">
            {stage === "paying" ? "Contacting the bank." : stage === "paid" ? "Payment OK." : stage === "printing" ? "Printing your boarding pass." : printed ? "Your boarding pass is out of the kiosk." : ""}
          </p>
          {!live && <p className="absolute inset-x-0 top-1/3 text-center text-sm font-semibold text-navy">Bringing the kiosk over…</p>}
        </div>

        {/* What the kiosk is doing, and the card form */}
        <div className="terminal-desk">
          {phase === "printed" && ticket ? (
            <>
              <div className="space-y-2">
                <p className={ui.kicker}>Payment OK</p>
                <h2 className={CARD_TITLE}>You&apos;re going. Have a good flight.</h2>
                <p className={ui.muted}>Your pass is printing. Pull it out of the kiosk; the PDF e-ticket is the one to keep.</p>
              </div>
              <div className="space-y-5">
                <dl className="grid grid-cols-2 gap-4 border-y-[1.5px] border-navy py-4 text-navy">
                  <div>
                    <dt className={ui.label}>Reference</dt>
                    <dd className="font-display text-2xl font-extrabold italic tracking-wide">{ticket.bookingReference}</dd>
                  </div>
                  <div>
                    <dt className={ui.label}>Paid</dt>
                    <dd className="font-display text-2xl font-extrabold italic">{money(ticket.totalPaid, ticket.currency)}</dd>
                  </div>
                </dl>
                <TicketDownload bookingId={booking.id} reference={ticket.bookingReference} />
              </div>
            </>
          ) : (
            <>
              <div className="space-y-3">
                <p className={ui.kicker}>Check-out</p>
                <h2 className={CARD_TITLE}>One tap and you&apos;re boarding.</h2>
                {booking.holdExpiresAt && <HoldTimer expiresAt={booking.holdExpiresAt} />}
              </div>
              <div className="space-y-4">
                <ul className="divide-y divide-navy/15 border-y-[1.5px] border-navy text-sm text-navy">
                  {booking.passengers.map((p, i) => (
                    <li key={i} className="flex items-baseline justify-between gap-3 py-2">
                      <span className="font-semibold">{`${p.firstName} ${p.lastName}`}</span>
                      <span className="text-xs uppercase tracking-[0.12em] text-navy/70">
                        {booking.segments.map((s) => s.seats.find((x) => x.passengerIndex === i)?.seat ?? (p.type === "infant" ? "lap" : "any")).join(" · ")}
                        {p.extraBags ? ` · +${plural(p.extraBags, "bag")}` : ""}
                      </span>
                    </li>
                  ))}
                  <li className="flex items-baseline justify-between gap-3 py-3">
                    <span className={ui.label}>Total</span>
                    <span className={ui.stat}>{total}</span>
                  </li>
                </ul>

                {phase === "stripe" && session && stripePromise ? (
                  <div className="panel bg-cream-light p-4">
                    <Elements stripe={stripePromise} options={{ clientSecret: session.clientSecret, appearance: { theme: "flat", variables: { colorPrimary: "#2D3A73", borderRadius: "0px" } } }}>
                      <CardForm paymentId={session.paymentId} onSent={() => setPhase("waiting")} onCancel={cancel} />
                    </Elements>
                  </div>
                ) : phase === "waiting" ? (
                  <p className={ui.note}>The bank has your card. Waiting for it to confirm the booking; this takes a few seconds.</p>
                ) : phase === "card" || busy ? (
                  <p className={ui.note}>Opening the card reader…</p>
                ) : live ? (
                  <p className="terminal-tap">
                    <i aria-hidden />
                    {phase === "failed" ? "Tap PAY BY CARD on the kiosk's screen to try another card." : "Tap PAY BY CARD on the kiosk's screen."}
                  </p>
                ) : (
                  // No kiosk on this screen (yet): the same payment, from a plain button
                  <button type="button" className={`${ui.primary} w-full justify-center`} disabled={busy} onClick={pay}>
                    <span>{phase === "failed" ? "Try another card" : `Pay ${total} by card`}</span>
                  </button>
                )}
                {error && (
                  <p role="alert" className={ui.error}>
                    {error}{" "}
                    {!stripePromise && (
                      <Link href={`/checkout/flight/${booking.id}/payment`} className={ui.link}>
                        Open the check-out page
                      </Link>
                    )}
                  </p>
                )}
                <p className="text-xs text-navy/60">Card details go straight to Stripe. The booking is confirmed only once our server has checked the payment.</p>
              </div>
            </>
          )}
        </div>
      </section>

      {ticket && (
        <div ref={done} className="relative mx-auto w-full max-w-6xl scroll-mt-28 space-y-10 bg-cream px-4 py-12 sm:px-8">
          <h2 className={ui.subtitle}>Every pass</h2>
          {ticket.flights.map((leg, index) => (
            <BoardingPass key={`${leg.flightId}-${index}`} ticket={ticket} leg={leg} index={index} />
          ))}
          <p className="text-xs text-navy/60">Times are local to each airport. Take a passport or ID matching the names above to the airport.</p>
          <div className="flex flex-wrap gap-4">
            <Link href={`/flight-bookings/${booking.id}`} className={ui.secondary}>
              Booking details
            </Link>
            <Link href="/flight-bookings" className={ui.ghost}>
              All my flights
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

/** Stripe's card form; sends the card, then hands over to the waiting screen */
function CardForm({ paymentId, onSent, onCancel }: { paymentId: string; onSent: () => void; onCancel: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!stripe || !elements || busy) return;
    setBusy(true);
    setError(null);
    try {
      // A bank that wants its own check (3-D Secure) brings the traveller back here
      const back = new URL(window.location.href);
      back.searchParams.set("payment_id", paymentId);
      const result = await stripe.confirmPayment({ elements, confirmParams: { return_url: back.toString() }, redirect: "if_required" });
      if (result.error) setError(result.error.message ?? "The card was not accepted. Check the details and try again.");
      else onSent();
    } catch {
      setError("Stripe could not be reached. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <PaymentElement onReady={() => setReady(true)} options={{ layout: "tabs" }} />
      {error && (
        <p role="alert" className={ui.error}>
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" className={`${ui.primary} flex-1 justify-center`} disabled={!stripe || !ready || busy}>
          <span>{busy ? "Paying…" : "Pay securely"}</span>
        </button>
        <button type="button" className={ui.ghost} onClick={onCancel} disabled={busy}>
          Take the card out
        </button>
      </div>
    </form>
  );
}
