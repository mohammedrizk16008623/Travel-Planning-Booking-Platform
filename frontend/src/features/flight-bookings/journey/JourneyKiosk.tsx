"use client";

// PAY-01 and FLT-23 at the end of the 3D journey. The view comes out of the
// sky the plane just left, through the glass wall of a departure hall, round
// to the check-out kiosk standing in front of the glass (the plane flying
// off over the airport outside), with everything on its screen: the trip,
// the total and the seats' hold.
// "Pay by card" taps a card on the kiosk's contactless reader, with a blip,
// and goes on to the payment page (journey/PayStep.tsx, Stripe's card form).
// Back from it, the card is still on the reader while the bank answers; once
// the backend has the verified webhook and the booking is confirmed, the card
// comes off, the kiosk beeps, says payment OK and prints the real boarding
// pass, the camera comes down to the slot and what to do next is listed at
// the left (print the pass, the e-ticket, the booking). A refused payment
// takes the card off with a low beep and the screen says so.
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import type { KioskLink } from "@/components/checkout/kioskRig";
import type { PassData, ScreenState } from "@/components/checkout/passArt";
import type { CabinId } from "@/components/scene/cabinShape";
import { paymentAfterCard, paymentRefundedInstead, type PaymentDetails } from "@/features/payments/types";
import { api } from "@/features/platform/client";

import { BoardingPass } from "../components/BoardingPass";
import { HoldTimer } from "../components/HoldTimer";
import { TicketDownload } from "../components/TicketActions";
import { money } from "../format";
import type { FlightBookingDetail, FlightConfirmation, FlightTicket } from "../types";
import { TripCheck } from "./TripCheck";
import { ui } from "../ui";
import { SceneGuard } from "./SceneGuard";
import { holdOver, kioskUrl, submittedPayment, trackSubmission } from "./paymentReturn";

const KioskScene = dynamic(() => import("@/components/checkout/KioskScene"), { ssr: false });

// How long the card takes to come down onto the reader (journey.css)
const TAP_MS = 1300;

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

/** The kiosk's speaker: tones of [hertz, seconds] one after another */
function tones(notes: [number, number][], volume = 0.08) {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    let at = ctx.currentTime;
    for (const [f, length] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.value = f;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(volume, at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + length - 0.01);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + length);
      at += length + 0.02;
    }
    setTimeout(() => void ctx.close(), (at - ctx.currentTime) * 1000 + 300);
  } catch {
    // No sound is fine
  }
}
/** The card read: a short blip */
const blip = () => tones([[1760, 0.07]], 0.05);
/** Paid: two rising notes. Refused: two low falling ones */
const beep = (ok: boolean) => tones(ok ? [[880, 0.12], [1320, 0.16]] : [[392, 0.2], [262, 0.34]]);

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

// The same test as the journey's (Journey.tsx): wide, and tall enough
const WIDE = "(min-width: 48rem) and (min-height: 33.75rem)";
// With no 3D here (or with ?flat in the address, to try it), or once the
// hall has not come in after this long (ms), the kiosk is a flat panel
const FLAT_AFTER = 12_000;
const wideNow = (change: () => void) => {
  const m = window.matchMedia(WIDE);
  m.addEventListener("change", change);
  return () => m.removeEventListener("change", change);
};

/** m:ss to a time, or null */
function left(until: string | null, now: number) {
  if (!until) return null;
  const ms = Math.max(0, new Date(until).getTime() - now);
  return `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1_000)).padStart(2, "0")}`;
}

type Phase = "review" | "card" | "waiting" | "printed" | "failed";

type Props = {
  booking: FlightBookingDetail;
  resumePayment: string | null;
  /** Come out of the sky into the hall (not after a reload) */
  zoom: boolean;
  /** The plane has come down to the hall (false while the hall loads,
   * unseen, during the descent) */
  arrived?: boolean;
  /** The window, for the plane's scene to draw its sky into */
  windowRef: (el: HTMLDivElement | null) => void;
  /** Back to the seats, from the button at the bottom left */
  onBack?: () => void;
};

export function JourneyKiosk({ booking, resumePayment, zoom, arrived = true, windowRef, onBack }: Props) {
  const router = useRouter();
  const host = useRef<HTMLDivElement>(null);
  const glass = useRef<HTMLDivElement | null>(null);
  const hall = useRef<HTMLElement>(null);
  const payButton = useRef<HTMLButtonElement>(null);
  const done = useRef<HTMLDivElement>(null);
  const wide = useSyncExternalStore(
    wideNow,
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
  const [phase, setPhase] = useState<Phase>(resumePayment ? "waiting" : "review");
  const [stage, setStage] = useState<ScreenState>(resumePayment ? "paying" : "idle");
  const paymentId = resumePayment;
  const [delayed, setDelayed] = useState(false);
  // FLT-22: the seats' hold has run out, so no card is taken any more
  const [out, setOut] = useState(false);
  // The card on the reader came off (the bank has answered)
  const [off, setOff] = useState(false);
  const [ticket, setTicket] = useState<FlightTicket | null>(null);
  const [error, setError] = useState<string | null>(null);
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
    const tick = () => {
      l.form.hold = left(booking.holdExpiresAt ?? null, Date.now()) ?? undefined;
      setOut(holdOver(booking.holdExpiresAt));
    };
    tick();
    const clock = setInterval(tick, 1_000);
    return () => clearInterval(clock);
  }, [booking.holdExpiresAt]);

  // Standing in the hall in proportion to it, come out to once it is in
  // and the plane has come down. On a phone the camera stays close in, so
  // the screen is big enough to tap; on a wide screen the screen and the
  // reader both stay in view while the card is on it
  const near = (live && arrived) || !zoom;
  useEffect(() => {
    const l = link.current;
    l.stand = wide ? STAND.wide : STAND.narrow;
    l.cardEl = null;
    l.form.card = false;
    l.near = near ? 1 : 0;
    l.look = !wide && near && phase !== "printed";
  }, [wide, phase, near]);

  // The hall runs up under the navbar (its padding, journey.css), so the
  // navbar shows the hall's own sky; the camera frames the room below it
  useEffect(() => {
    const el = hall.current;
    if (!el) return;
    const measure = () => (link.current.top = parseFloat(getComputedStyle(el).paddingTop) || 0);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // What went wrong, on the kiosk's screen too
  useEffect(() => {
    link.current.form.note = error ?? undefined;
  }, [error]);

  // The hall comes in as if the view had been the sky through its glass all
  // along: once the kiosk is in, the plane's scene gets the sky's part of
  // the window (it flies off into it, as small as the hall's camera has come
  // out, data-pulled), and the camera comes out of the sky to the kiosk
  useEffect(() => {
    if (!live || !arrived) return;
    windowRef(glass.current);
    return () => windowRef(null);
  }, [live, arrived, windowRef]);
  // The title comes in once the hall has
  const [titled, setTitled] = useState(!zoom);
  useEffect(() => {
    if (!live || !arrived || titled) return;
    const show = setTimeout(() => setTitled(true), 2200);
    return () => clearTimeout(show);
  }, [live, arrived, titled]);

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

  // A restored page only tells us that the traveller left the card form.
  // Re-read the booking on the server, including after browser Back. If the
  // card was submitted, keep checking that payment until we know its outcome.
  const sentToPay = useRef(false);
  useEffect(() => {
    const restore = () => {
      const submitted = submittedPayment(booking.id);
      if (!sentToPay.current && (resumePayment || !submitted)) return;
      sentToPay.current = false;
      window.location.replace(kioskUrl(booking.id, submitted));
    };
    restore();
    const shown = (e: PageTransitionEvent) => e.persisted && restore();
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, [booking.id, resumePayment]);

  // The booking's own ticket is authoritative, even if payment processing
  // or notification delivery has not yet finished. Never overlap polls.
  useEffect(() => {
    if (phase !== "waiting" || !paymentId) return;
    let stopped = false;
    let timer: number;
    const accepted = new URLSearchParams(window.location.search).get("redirect_status") === "succeeded";
    const slow = window.setTimeout(() => setDelayed(true), 15000);
    const look = async () => {
      try {
        const result = await api<FlightConfirmation>(`/flight-bookings/${booking.id}/confirmation`);
        if (stopped) return;
        const l = link.current;
        if (result.ticket) {
          const t = result.ticket;
          trackSubmission(booking.id, null);
          l.data = passFrom(t.flights[0], leadName(t.passengers.map((p) => p.name)), t.bookingReference, "SHOW THE E-TICKET AT THE AIRPORT");
          if (l.stage === "idle") l.pay();
          l.waiting = false;
          setTicket(t);
          setOff(true);
          setPhase("printed");
          beep(true);
          return;
        }
        const p = paymentAfterCard(await api<PaymentDetails>(`/payments/${encodeURIComponent(paymentId)}`), accepted);
        if (stopped) return;
        if (p.bookingType !== "flight" || p.bookingId !== booking.id || p.paymentId !== paymentId) {
          window.location.replace(`/flight-bookings/${booking.id}`);
          return;
        }
        if (paymentRefundedInstead(p) || result.status === "Expired" || result.status === "Cancelled") {
          trackSubmission(booking.id, null);
          window.location.replace(`/flight-bookings/${booking.id}`);
          return;
        }
        if (p.status === "failed" || p.status === "canceled") {
          trackSubmission(booking.id, null);
          setError("This payment failed or was canceled. Check your booking before retrying.");
          l.waiting = false;
          l.again();
          setOff(true);
          setPhase("failed");
          beep(false);
          return;
        }
      } catch {
        // An unreachable server is not proof of a failed payment.
      }
      if (!stopped) timer = window.setTimeout(look, 2500);
    };
    void look();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearTimeout(slow);
    };
  }, [booking.id, paymentId, phase]);

  /** The card comes down onto the reader, then on to the payment page */
  function pay() {
    if (phase === "card") return;
    if (holdOver(booking.holdExpiresAt)) {
      setOut(true);
      return;
    }
    setError(null);
    setOff(false);
    setPhase("card");
    setTimeout(blip, TAP_MS - 150);
    setTimeout(() => {
      sentToPay.current = true;
      router.push(`/flight-bookings/${booking.id}/pay`);
    }, TAP_MS + 350);
  }

  const printed = stage === "take" || stage === "done";
  const paid = printed || phase === "printed";
  // The card: coming down onto the reader, on it (back from the payment
  // page, until the bank answers), then off it
  const cardClass = phase === "card" ? "pay-card-in" : phase === "waiting" && live && !off ? "pay-card-on" : off && (phase === "printed" || phase === "failed") ? "pay-card-out" : "";

  return (
    <div>
      <section ref={hall} className="terminal-hall" aria-label="Check-out kiosk" data-flat={plain ? "" : undefined}>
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
            disabled={!live || out || !(phase === "review" || phase === "failed")}
            onClick={pay}
            onFocus={() => (link.current.form.focus = "pay")}
            onBlur={() => (link.current.form.focus = null)}
            onPointerEnter={() => (link.current.form.hover = true)}
            onPointerLeave={() => (link.current.form.hover = false)}
            style={{ display: "none" }}
            className="absolute left-0 top-0 z-10 cursor-pointer border-0 bg-transparent p-0 outline-none disabled:cursor-default"
          />
          {/* The card, tapped on the kiosk's contactless reader */}
          <div
            ref={(el) => {
              link.current.readerEl = el;
            }}
            className="pointer-events-none absolute left-0 top-0 z-10"
            aria-hidden
          >
            <span className={`pay-card ${cardClass}`}>
              <i />
            </span>
          </div>
        </div>

        {/* What the hall is for, in its own space over the glass */}
        <div className="terminal-title" data-away={!plain && !titled ? "" : undefined}>
          <p className="terminal-kicker">{paid ? "Payment OK" : "Check-out"}</p>
          <h2>{paid ? "You're going." : (
              <>
                Ready for <span className="whitespace-nowrap">take-off?</span>
              </>
            )}
          </h2>
          <p className="terminal-line">
            <span>
            {!live && !plain
              ? "Bringing the kiosk over…"
              : paid
                ? plain
                  ? "Your boarding passes are below."
                  : "Take your boarding pass from the kiosk."
                : out && (phase === "review" || phase === "failed")
                  ? "The hold on your seats has run out. Start again from the flight."
                  : phase === "card"
                    ? "Reading the card…"
                    : phase === "waiting"
                      ? "Checking the payment with the bank…"
                      : phase === "failed"
                        ? `Tap Pay by card${plain ? "" : " on the kiosk's screen"} to try another card.`
                        : plain
                          ? "Check your trip, then tap Pay by card."
                          : "Check your trip on the kiosk, then tap Pay by card on its screen."}
            </span>
          </p>
          {phase === "waiting" && delayed && (
            <p role="status" className="mt-3 max-w-sm text-sm">
              Still checking. Please don’t pay again.{" "}
              <Link href={`/flight-bookings/${booking.id}`} className="underline">View booking status</Link>
            </p>
          )}
          {/* FLT-21: the kiosk's screen holds the lead name and total; the
              whole trip (every leg, passenger and bag) opens here */}
          {!plain && live && (phase === "review" || phase === "failed") && (
            <details className="terminal-check">
              <summary>Check the whole trip</summary>
              <div className="panel mt-2 max-h-[50vh] overflow-y-auto bg-cream-light p-4 text-left">
                <TripCheck booking={booking} />
              </div>
            </details>
          )}
          {/* Paid: what to do next */}
          {ticket && !plain && (
            <div className="terminal-actions">
              <button type="button" className="btn-slant" onClick={() => window.print()}>
                <span>Print boarding pass</span>
              </button>
              <TicketDownload bookingId={booking.id} reference={ticket.bookingReference} primary={false} />
              <div className="terminal-links flex flex-wrap gap-x-5 gap-y-2">
                <Link href={`/flight-bookings/${booking.id}`} className="btn-slant-ghost">
                  Booking details
                </Link>
                <Link href="/flight-bookings" className="btn-slant-ghost">
                  All my flights
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Back to the seats, while nothing is paid */}
        {onBack && (phase === "review" || phase === "failed") && (live || plain) && (
          <div className="journey-nav terminal-nav">
            <button type="button" className="ticket-button" onClick={onBack}>
              <span className="ticket-main">
                <span className="ticket-arrow ticket-arrow-back" aria-hidden>
                  ←
                </span>
                Back to seats
              </span>
            </button>
          </div>
        )}

        {/* No 3D here: the kiosk's screen as a flat panel, with a real button */}
        {plain && (
          <div className="terminal-flat panel bg-cream-light">
            <p className={ui.kicker}>Your trip</p>
            <p className="mb-3 text-sm text-navy/70">
              {flatPass.fromCity} to {flatPass.toCity}
            </p>
            {/* FLT-21: every leg, passenger, bag and the total */}
            <TripCheck booking={booking} />
            {error && <p className={`${ui.note} mt-4`}>{error}</p>}
            <div className="mt-5">
              {phase === "review" || phase === "failed" ? (
                <button type="button" className="btn-slant" disabled={out} onClick={pay}>
                  <span>{phase === "failed" ? "Try another card" : "Pay by card"}</span>
                </button>
              ) : phase === "card" ? (
                <p className="text-sm font-bold text-navy">Opening the payment page…</p>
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

      {ticket && (
        <div className="relative bg-cream print:static">
        <div ref={done} className="journey-passes relative mx-auto w-full max-w-6xl scroll-mt-28 space-y-10 px-4 py-12 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-6 print:hidden">
            <h2 className={ui.subtitle}>Every pass</h2>
            <TicketDownload bookingId={booking.id} reference={ticket.bookingReference} />
          </div>
          {ticket.flights.map((leg, index) => (
            <BoardingPass key={`${leg.flightId}-${index}`} ticket={ticket} leg={leg} index={index} />
          ))}
          <p className="text-xs text-navy/60">Times are local to each airport. Take a passport or ID matching the names above to the airport.</p>
          <div className="flex flex-wrap gap-4 print:hidden">
            <Link href={`/flight-bookings/${booking.id}`} className={ui.secondary}>
              Booking details
            </Link>
            <Link href="/flight-bookings" className={ui.ghost}>
              All my flights
            </Link>
          </div>
        </div>
        </div>
      )}
    </div>
  );
}
