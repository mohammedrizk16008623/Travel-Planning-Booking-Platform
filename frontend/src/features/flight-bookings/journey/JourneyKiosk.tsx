"use client";

// PAY-01 and FLT-23 at the end of the 3D journey. The view comes out of the
// sky the plane just left, through the glass wall of a departure hall, round
// to the check-out kiosk standing in front of the glass (the plane flying
// off over the airport outside), with everything on its screen: the trip,
// the total and the seats' hold.
// "Pay by card" slides a card into the kiosk's reader and the camera closes
// in on the screen, where Stripe's card form sits. Once the backend has the
// verified webhook and the booking is confirmed, the kiosk beeps, says
// payment OK and prints the real boarding pass; the camera comes down to the
// slot, and the passes, e-ticket and links appear below.
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";

import type { KioskLink } from "@/components/checkout/kioskRig";
import type { PassData, ScreenState } from "@/components/checkout/passArt";
import type { CabinId } from "@/components/scene/cabinShape";
import type { PaymentDetails, PaymentSession } from "@/features/payments/types";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";

import { BoardingPass } from "../components/BoardingPass";
import { HoldTimer } from "../components/HoldTimer";
import { TicketDownload } from "../components/TicketActions";
import { money } from "../format";
import type { FlightBookingDetail, FlightConfirmation, FlightTicket } from "../types";
import { ui } from "../ui";
import { SceneGuard } from "./SceneGuard";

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

/** Where the kiosk stands, as shares of the hall: on a wide screen close
 * up right of the middle, its screen the biggest thing in view and its foot
 * below the window, seen from just over the screen and a little from its
 * right, the glass and the plane landing outside off to the left (on a
 * narrower window smaller, so the whole screen shows, clear of the title);
 * on a phone in the middle */
const STAND = {
  wide: { base: 1.9, tall: 1.75, x: 0.58, eye: 1.25, turn: 18, span: 0.52, clear: 0.38 },
  narrow: { base: 0.9, tall: 0.6, x: 0.5, eye: 1.0, turn: 10, span: 0.94 },
};

const WIDE = "(min-width: 48rem)";
// With no 3D here (or with ?flat in the address, to try it), or once the
// hall has not come in after this long (ms), the kiosk is a flat panel
const FLAT_AFTER = 12_000;
const wideNow = (change: () => void) => {
  const m = window.matchMedia(WIDE);
  m.addEventListener("change", change);
  return () => m.removeEventListener("change", change);
};

/** Stripe's form, drawn in the kiosk screen's own colours (passArt.ts) */
const ON_SCREEN = {
  theme: "flat" as const,
  variables: {
    colorPrimary: "#FFF1E6",
    colorBackground: "#C6317F",
    colorText: "#FFF1E6",
    colorTextSecondary: "#FFB4D3",
    colorTextPlaceholder: "#FFB4D3",
    colorDanger: "#FFE08A",
    colorIcon: "#FFB4D3",
    borderRadius: "0px",
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    fontSizeBase: "15px",
    spacingUnit: "3px",
  },
  rules: {
    ".Input": { border: "2px solid #FFB4D3", boxShadow: "none" },
    ".Input:focus": { border: "2px solid #FFF1E6", boxShadow: "none" },
    ".Label": { textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: "700", fontSize: "11px" },
    ".Tab": { border: "2px solid #FFB4D3", boxShadow: "none" },
    ".Tab--selected": { border: "2px solid #FFF1E6", boxShadow: "none" },
  },
};
/** And on paper, on a phone, under the kiosk */
const ON_PAPER = { theme: "flat" as const, variables: { colorPrimary: "#2D3A73", borderRadius: "0px" } };

/** m:ss to a time, or null */
function left(until: string | null, now: number) {
  if (!until) return null;
  const ms = Math.max(0, new Date(until).getTime() - now);
  return `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1_000)).padStart(2, "0")}`;
}

type Phase = "review" | "card" | "stripe" | "waiting" | "printed" | "failed";

type Props = {
  booking: FlightBookingDetail;
  resumePayment: string | null;
  /** Come out of the sky into the hall (not after a reload) */
  zoom: boolean;
  /** The window, for the plane's scene to draw its sky into */
  windowRef: (el: HTMLDivElement | null) => void;
};

export function JourneyKiosk({ booking, resumePayment, zoom, windowRef }: Props) {
  const router = useRouter();
  const host = useRef<HTMLDivElement>(null);
  const glass = useRef<HTMLDivElement | null>(null);
  const cardBox = useRef<HTMLDivElement>(null);
  const payButton = useRef<HTMLButtonElement>(null);
  const done = useRef<HTMLDivElement>(null);
  const wide = useSyncExternalStore(
    wideNow,
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
  const [phase, setPhase] = useState<Phase>(resumePayment ? "waiting" : "review");
  const [stage, setStage] = useState<ScreenState>(resumePayment ? "paying" : "idle");
  const [session, setSession] = useState<PaymentSession | null>(null);
  const [paymentId, setPaymentId] = useState<string | null>(resumePayment);
  const [ticket, setTicket] = useState<FlightTicket | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState(false);
  const [flat, setFlat] = useState<false | "late" | "off">(false);
  const plain = flat === "off" || (flat === "late" && !live);
  const names = booking.passengers.map((p) => `${p.firstName} ${p.lastName}`.trim());
  const total = money(booking.price.totalPrice, booking.price.currency);
  const first = booking.segments[0];
  const flatPass = passFrom(first, leadName(names), booking.bookingReference ?? "PENDING", "");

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
    whole: true,
    stand: STAND.wide,
    near: zoom ? 0 : 1,
    plane: true,
    look: false,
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
    l.paneEl = glass.current;
    // The seats' hold, counting down on the kiosk's screen
    const tick = () => (l.form.hold = left(booking.holdExpiresAt ?? null, Date.now()) ?? undefined);
    tick();
    const clock = setInterval(tick, 1_000);
    return () => clearInterval(clock);
  }, [booking.holdExpiresAt]);

  // Standing in the hall in proportion to it, come out to once it is in.
  // The camera closes in on the screen for the card form (on a wide screen,
  // where the form sits on the screen) and while the bank answers; on a
  // phone it stays close in, so the screen is big enough to tap, the card
  // form going under the kiosk
  const near = live || !zoom;
  useEffect(() => {
    const l = link.current;
    l.stand = wide ? STAND.wide : STAND.narrow;
    l.cardEl = wide ? cardBox.current : null;
    l.form.card = wide && phase === "stripe";
    l.near = near ? 1 : 0;
    l.look = phase === "waiting" || (wide ? phase === "stripe" : near && phase !== "printed");
  }, [wide, phase, near]);

  // What went wrong, on the kiosk's screen too
  useEffect(() => {
    link.current.form.note = error ?? undefined;
  }, [error]);

  // The hall comes in as if the view had been the sky through its glass all
  // along: once the kiosk is in, the plane's scene gets the sky's part of
  // the window (it flies off into it, as small as the hall's camera has come
  // out, data-pulled), and the camera comes out of the sky to the kiosk
  useEffect(() => {
    if (!live) return;
    windowRef(glass.current);
    return () => windowRef(null);
  }, [live, windowRef]);
  // The title comes in once the hall has
  const [titled, setTitled] = useState(!zoom);
  useEffect(() => {
    if (!live || titled) return;
    const show = setTimeout(() => setTitled(true), 2200);
    return () => clearTimeout(show);
  }, [live, titled]);

  // No 3D here, or the hall slow to come: the flat kiosk
  useEffect(() => {
    if (live) return;
    const canvas = document.createElement("canvas");
    const off = new URLSearchParams(window.location.search).has("flat") || !("gpu" in navigator || canvas.getContext("webgl2"));
    const late = setTimeout(() => setFlat(off ? "off" : "late"), off ? 0 : FLAT_AFTER);
    return () => clearTimeout(late);
  }, [live]);
  // On the flat kiosk, the passes come into view once they are in
  useEffect(() => {
    if (plain && ticket && done.current) done.current.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [plain, ticket]);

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
    // No card form on this computer: the plain check-out page takes the payment
    if (!stripePromise) {
      router.push(`/checkout/flight/${booking.id}/payment`);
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
      // The card slides into the reader, then the camera closes in on the
      // screen and the card form opens on it
      setPhase("card");
      setTimeout(() => setPhase("stripe"), 1100);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  // The card is in: the screen talks to the bank until the backend confirms
  const sent = () => {
    const l = link.current;
    l.waiting = true;
    l.form.card = false;
    l.pay();
    setPhase("waiting");
  };
  const cancel = () => {
    link.current.form.card = false;
    setPhase("review");
  };

  const printed = stage === "take" || stage === "done";
  const paying = phase === "card" || phase === "stripe" || phase === "waiting";
  const form =
    session && stripePromise && phase === "stripe" ? (
      <Elements stripe={stripePromise} options={{ clientSecret: session.clientSecret, appearance: wide && !plain ? ON_SCREEN : ON_PAPER }}>
        <CardForm paymentId={session.paymentId} total={total} onScreen={wide && !plain} onSent={sent} onCancel={cancel} />
      </Elements>
    ) : null;

  return (
    <div>
      <section className="terminal-hall" aria-label="Check-out kiosk" data-flat={plain ? "" : undefined}>
        {/* The sky's part of the window, for the plane's scene: the hall's
            scene keeps it where its camera sees the sky */}
        <div ref={glass} className="hall-sky" aria-hidden />

        {/* The hall itself, the airport outside its glass and the kiosk in front of it */}
        <div className="terminal-kiosk">
          <div ref={host} className="absolute inset-0 touch-pan-y select-none">
            {flat !== "off" && (
              <SceneGuard onFail={() => setFlat("off")}>
                <KioskScene link={link} host={host} paused={false} plane />
              </SceneGuard>
            )}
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
          {/* Stripe's card form, over its frame on the screen */}
          <div ref={cardBox} className="terminal-card" style={{ visibility: "hidden" }}>
            {wide && !plain && form}
          </div>
          {/* The card, sliding into the kiosk's reader */}
          <div
            ref={(el) => {
              link.current.readerEl = el;
            }}
            className="pointer-events-none absolute left-0 top-0 z-10"
            aria-hidden
          >
            <span className={`pay-card ${paying ? "pay-card-in" : ""}`}>
              <i />
            </span>
          </div>
        </div>

        {/* What the hall is for, in its own space over the glass */}
        <div className="terminal-title" data-away={!plain && (paying || !titled) ? "" : undefined}>
          <p className="terminal-kicker">{printed || phase === "printed" ? "Payment OK" : "Check-out"}</p>
          <h2>{printed || phase === "printed" ? "You're going." : (
              <>
                Ready for <span className="whitespace-nowrap">take-off?</span>
              </>
            )}
          </h2>
          <p className="terminal-line">
            <span>
            {!live && !plain
              ? "Bringing the kiosk over…"
              : printed || phase === "printed"
                ? "Take your boarding pass from the kiosk. The e-ticket is below."
                : phase === "failed"
                  ? "Tap Pay by card on the kiosk's screen to try another card."
                  : plain
                    ? "Check your trip, then tap Pay by card."
                    : "Check your trip on the kiosk, then tap Pay by card on its screen."}
            </span>
          </p>
        </div>

        {/* No 3D here: the kiosk's screen as a flat panel, with a real button */}
        {plain && (
          <div className="terminal-flat panel bg-cream-light">
            <p className={ui.kicker}>Your trip</p>
            <p className="font-display text-3xl font-extrabold italic tracking-[-0.03em] text-navy">
              {first.origin.iata} <span className="text-magenta" aria-hidden>→</span>
              <span className="sr-only">to</span> {first.destination.iata}
            </p>
            <p className="text-sm text-navy/70">
              {flatPass.fromCity} to {flatPass.toCity}, {first.flightNumber}
            </p>
            <dl className={`${ui.facts} mt-4`}>
              <div>
                <dt className={ui.kicker}>Lead passenger</dt>
                <dd className="font-bold text-navy">{leadName(names)}</dd>
              </div>
              <div>
                <dt className={ui.kicker}>Cabin</dt>
                <dd className="font-bold text-navy">{first.cabinClass}</dd>
              </div>
              <div>
                <dt className={ui.kicker}>Seat</dt>
                <dd className="font-bold text-navy">{flatPass.seat}</dd>
              </div>
            </dl>
            <p className={`${ui.stat} mt-4`}>{total}</p>
            {error && <p className={`${ui.note} mt-4`}>{error}</p>}
            <div className="mt-5">
              {phase === "review" || phase === "failed" ? (
                <button type="button" className="btn-slant" disabled={busy} onClick={pay}>
                  <span>{busy ? "Opening…" : phase === "failed" ? "Try another card" : "Pay by card"}</span>
                </button>
              ) : phase === "card" ? (
                <p className="text-sm font-bold text-navy">Opening the card form…</p>
              ) : phase === "stripe" ? (
                form
              ) : phase === "waiting" ? (
                <p className="text-sm font-bold text-navy">Contacting the bank…</p>
              ) : (
                <p className="text-sm font-bold text-navy">Payment OK. Your boarding passes are below.</p>
              )}
            </div>
          </div>
        )}

        {/* What the screen shows, for a screen reader */}
        <div className="sr-only">
          <p>
            {first.origin.iata} to {first.destination.iata}, {names.join(", ")}. Total {total}.
          </p>
          {/* (It also reloads the page from the server when the hold runs out) */}
          {booking.holdExpiresAt && !ticket && <HoldTimer expiresAt={booking.holdExpiresAt} />}
          <p role="status">
            {stage === "paying" ? "Contacting the bank." : stage === "paid" ? "Payment OK." : stage === "printing" ? "Printing your boarding pass." : printed ? "Your boarding pass is out of the kiosk." : ""}
          </p>
          {error && <p role="alert">{error}</p>}
        </div>
      </section>

      {/* On a phone, the card form under the kiosk */}
      {!wide && !plain && form && <div className="panel mx-4 my-6 bg-cream-light p-4">{form}</div>}

      {ticket && (
        <div ref={done} className="relative mx-auto w-full max-w-6xl scroll-mt-28 space-y-10 bg-cream px-4 py-12 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <h2 className={ui.subtitle}>Every pass</h2>
            <TicketDownload bookingId={booking.id} reference={ticket.bookingReference} />
          </div>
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

/** Stripe's card form; sends the card, then hands over to the waiting screen.
 * On the kiosk's screen its buttons are the screen's own */
function CardForm({ paymentId, total, onScreen, onSent, onCancel }: { paymentId: string; total: string; onScreen: boolean; onSent: () => void; onCancel: () => void }) {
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
    <form onSubmit={submit} className={onScreen ? "terminal-form" : "space-y-4"}>
      <PaymentElement onReady={() => setReady(true)} options={{ layout: "tabs" }} />
      {error && (
        <p role="alert" className={onScreen ? "terminal-form-error" : ui.error}>
          {error}
        </p>
      )}
      <div className={onScreen ? "terminal-form-actions" : "flex flex-wrap items-center gap-4"}>
        <button type="submit" className={onScreen ? "terminal-form-go" : `${ui.primary} flex-1 justify-center`} disabled={!stripe || !ready || busy}>
          <span>{busy ? "Paying…" : `Pay ${total}`}</span>
        </button>
        <button type="button" className={onScreen ? "terminal-form-back" : ui.ghost} onClick={onCancel} disabled={busy}>
          Take the card out
        </button>
      </div>
    </form>
  );
}
