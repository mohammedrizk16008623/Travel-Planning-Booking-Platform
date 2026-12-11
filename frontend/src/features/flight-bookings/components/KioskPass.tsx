"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import type { KioskLink } from "@/components/checkout/kioskRig";
import type { PassData, ScreenState } from "@/components/checkout/passArt";
import type { CabinId } from "@/components/scene/cabinShape";

import type { FlightTicket } from "../types";

const KioskScene = dynamic(() => import("@/components/checkout/KioskScene"), { ssr: false });

const CABIN: Record<string, CabinId> = {
  Economy: "economy",
  "Premium Economy": "premium_economy",
  Business: "business",
  First: "first",
};

const DAY = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

/** The lead passenger's pass for the first flight, in the kiosk's printed look. */
function passOf(ticket: FlightTicket): PassData {
  const leg = ticket.flights[0];
  const [y, m, d] = leg.departureLocal.date.split("-").map(Number);
  const lead = ticket.passengers[0];
  return {
    name: (ticket.passengers.length > 1 ? `${lead.name} +${ticket.passengers.length - 1}` : lead.name).toUpperCase(),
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
    ref: ticket.bookingReference,
    footer: "SHOW THE E-TICKET AT THE AIRPORT",
  };
}

/**
 * FLT-23: the home page's 3D boarding-pass kiosk (components/checkout),
 * printing this booking's real pass. The booking is already paid, so the
 * kiosk starts on its "payment OK" screen and prints straight away; once the
 * pass is out the camera comes down to the slot. The scene sits in a framed
 * window of sky beside the booking's details, so it never floats in empty
 * space. The flat passes below it are the full, accessible ticket.
 */
export function KioskPass({ ticket, children }: { ticket: FlightTicket; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<ScreenState>("paid");
  const [closer, setCloser] = useState(false);
  const [near, setNear] = useState(false);
  const [seen, setSeen] = useState(false);
  const [sheet, setSheet] = useState<string | null>(null);
  const printed = stage === "take" || stage === "done";

  const link = useRef<KioskLink>({
    stage: "paid",
    ready: true,
    data: passOf(ticket),
    closer: false,
    form: { name: "", focus: null, hover: false, total: "" },
    nameEl: null,
    payEl: null,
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
    l.onCloser = setCloser;
    // The camera stays on the screen while it prints, then goes down to the slot
    l.scrolled = () => (l.stage === "take" || l.stage === "done" ? 1 : 0);
  }, []);

  // Load as it nears, draw only while in sight
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const coming = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: "50% 0px" });
    const inView = new IntersectionObserver(([e]) => setSeen(e.isIntersecting));
    coming.observe(el);
    inView.observe(el);
    return () => {
      coming.disconnect();
      inView.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!sheet) return;
    const done = () => setSheet(null);
    window.addEventListener("afterprint", done);
    return () => window.removeEventListener("afterprint", done);
  }, [sheet]);

  const look = (on: boolean) => {
    link.current.closer = on;
    setCloser(on);
  };
  const said = stage === "printing" ? "Printing your boarding pass." : printed ? "Your boarding pass is out of the kiosk." : "";

  return (
    <section className="grid items-stretch gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]" aria-label="Your boarding pass">
      <div ref={frame} className="veil-sky relative h-[30rem] overflow-clip border-[1.5px] border-navy shadow-[0.5rem_0.5rem_0_var(--color-navy)] sm:h-[36rem] lg:h-[min(44rem,78svh)]">
        <div ref={host} className="absolute inset-0 touch-pan-y select-none">
          {near && <KioskScene link={link} host={host} paused={!seen} />}
        </div>
        <p role="status" className="sr-only">
          {said}
        </p>
        <div className={`absolute inset-x-3 bottom-3 z-10 flex flex-wrap justify-center gap-3 transition-[translate,opacity] duration-500 ${printed ? "" : "pointer-events-none translate-y-6 opacity-0"}`} inert={!printed}>
          <button type="button" className="btn-slant text-[0.78rem]" onClick={() => look(!closer)}>
            <span>{closer ? "Let go" : "Look closer"}</span>
          </button>
          <button
            type="button"
            className="btn-slant text-[0.78rem]"
            onClick={() => {
              const picture = link.current.picture();
              if (!picture) return;
              if (picture === sheet) window.print();
              else setSheet(picture);
            }}
          >
            <span>Print</span>
          </button>
        </div>
      </div>

      <div className="flex flex-col justify-center gap-6">{children}</div>

      {sheet &&
        createPortal(
          <div id="pass-print">
            {/* eslint-disable-next-line @next/next/no-img-element -- drawn in the browser just now */}
            <img alt="Your boarding pass" src={sheet} onLoad={() => window.print()} />
          </div>,
          document.body,
        )}
    </section>
  );
}
