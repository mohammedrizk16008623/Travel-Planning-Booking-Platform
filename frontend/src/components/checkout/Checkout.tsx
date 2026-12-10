"use client";

// The home page's last section: the trip chosen above, paid for at a boarding pass
// kiosk. The camera starts close on the kiosk's screen and the form is on that
// screen. The payment is a stand-in, nothing is charged and no card is asked for.
// When it goes through the section grows, the page scrolls down it to the slot,
// and the pass that comes out can be pulled about, looked at closely and sent to
// a real printer.
import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { airportByCode, type Airport } from "@/data/airports";
import type { CabinId } from "@/components/scene/cabinShape";
import { useTrip } from "@/components/home/trip";
import type { KioskLink } from "./kioskRig";
import { CABIN_NAME, hashOf, type PassData, type ScreenState } from "./passArt";

const KioskScene = dynamic(() => import("./KioskScene"), { ssr: false });

const FARE: Record<CabinId, number> = { first: 2960, business: 1480, premium_economy: 690, economy: 420 };
const SEATS: Record<CabinId, { rows: [number, number]; letters: string }> = {
  first: { rows: [1, 2], letters: "AD" },
  business: { rows: [5, 7], letters: "AD" },
  premium_economy: { rows: [10, 12], letters: "ACDF" },
  economy: { rows: [14, 20], letters: "ABCDEF" },
};

const someAirport = (not: Airport | null) => ["DXB", "IST", "LHR", "CDG"].map((c) => airportByCode(c)).find((a) => a && a !== not) ?? null;

function makePass(name: string, from: Airport, to: Airport, cabin: CabinId): PassData {
  const h = hashOf(`${from.code}${to.code}${cabin}`);
  const { rows, letters } = SEATS[cabin];
  const row = rows[0] + (h % (rows[1] - rows[0] + 1));
  const minutes = 6 * 60 + ((h >>> 5) % 56) * 15;
  return {
    name: name.trim() || "Traveller",
    fromCode: from.code,
    fromCity: from.city,
    toCode: to.code,
    toCity: to.city,
    cabin,
    seat: `${row}${letters[(h >>> 9) % letters.length]}`,
    flight: `CT ${100 + ((h >>> 3) % 800)}`,
    date: "",
    boards: `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`,
    gate: `${"ABCD"[(h >>> 12) % 4]}${1 + ((h >>> 14) % 24)}`,
    ref: (h % 2176782336).toString(36).toUpperCase().padStart(6, "0"),
  };
}

const topOf = (el: HTMLElement) => el.getBoundingClientRect().top + window.scrollY;

/** Takes the page to `to` itself (the page's own scrolling is smooth, and can't be
 * timed). Anything the visitor does to the scroll ends it there. Returns how to stop it */
function glide(to: number, seconds: number, done?: () => void) {
  const from = window.scrollY;
  const put = (top: number) => window.scrollTo({ top, behavior: "instant" });
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || Math.abs(to - from) < 2) {
    put(to);
    done?.();
    return () => {};
  }
  let frame = 0;
  const began = performance.now();
  const off = () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("wheel", taken);
    window.removeEventListener("touchstart", taken);
  };
  const taken = () => {
    off();
    done?.();
  };
  const step = (now: number) => {
    const t = Math.min(1, (now - began) / (seconds * 1000));
    put(from + (to - from) * t * t * (3 - 2 * t));
    if (t < 1) frame = requestAnimationFrame(step);
    else taken();
  };
  frame = requestAnimationFrame(step);
  window.addEventListener("wheel", taken, { passive: true });
  window.addEventListener("touchstart", taken, { passive: true });
  return off;
}

const twoWeeksOn = () => new Date(Date.now() + 14 * 864e5).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }).toUpperCase();

export default function Checkout() {
  const trip = useTrip();
  const [name, setName] = useState("");
  const [stage, setStage] = useState<ScreenState>("idle");
  const [closer, setCloser] = useState(false);
  const [near, setNear] = useState(false);
  const [seen, setSeen] = useState(false);
  const [live, setLive] = useState(false);
  const [low, setLow] = useState(false);
  const [sheet, setSheet] = useState<string | null>(null);
  const section = useRef<HTMLElement>(null);
  const pinned = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const payButton = useRef<HTMLButtonElement>(null);
  const link = useRef<KioskLink>({
    stage: "idle",
    ready: false,
    data: null,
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

  const from = trip.from ?? airportByCode("CAI");
  const to = trip.to ?? someAirport(from);
  const pass = from && to ? makePass(name, from, to, trip.cabin) : null;
  const passKey = pass ? JSON.stringify(pass) : "";
  const total = `$${FARE[trip.cabin].toLocaleString("en-US")}`;
  // Printing or printed: the section is long enough to scroll down to the slot
  const long = stage === "printing" || stage === "take" || stage === "done";

  useEffect(() => {
    const l = link.current;
    l.onStage = setStage;
    l.onCloser = setCloser;
    l.onLow = setLow;
    l.onLive = () => setLive(true);
    l.nameEl = nameField.current;
    l.payEl = payButton.current;
    l.scrolled = () => {
      const [outer, inner] = [section.current, pinned.current];
      if (!outer || !inner) return 0;
      const run = outer.offsetHeight - inner.offsetHeight;
      return run > 1 ? Math.min(1, Math.max(0, -outer.getBoundingClientRect().top / run)) : 0;
    };
  }, []);

  useEffect(() => {
    const l = link.current;
    l.ready = name.trim().length > 0;
    l.form.name = name;
    l.form.total = total;
    if (passKey) l.data = { ...(JSON.parse(passKey) as PassData), date: twoWeeksOn() };
  }, [name, total, passKey]);

  // The pass is coming out: down to the slot to meet it
  useEffect(() => {
    if (!long) return;
    let stop = () => {};
    const wait = window.setTimeout(() => {
      const el = section.current;
      if (el) stop = glide(topOf(el) + el.offsetHeight - (pinned.current?.offsetHeight ?? window.innerHeight), 1.5);
    }, 350);
    return () => {
      window.clearTimeout(wait);
      stop();
    };
  }, [long]);

  // The scene loads as the section nears, and only draws while it is in sight
  useEffect(() => {
    const el = section.current;
    if (!el) return;
    const coming = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: "80% 0px" });
    // At the flight map's resting position the two sections share an edge.
    // The observer counts that as intersecting even with zero visible pixels.
    const inView = new IntersectionObserver(([e]) => {
      setSeen(e.isIntersecting && e.intersectionRect.height > 0);
    }, { threshold: [0, 0.00001] });
    coming.observe(el);
    inView.observe(el);
    return () => {
      coming.disconnect();
      inView.disconnect();
    };
  }, []);

  // The printed page appears only once its picture is in place
  useEffect(() => {
    if (!sheet) return;
    const done = () => setSheet(null);
    window.addEventListener("afterprint", done);
    return () => window.removeEventListener("afterprint", done);
  }, [sheet]);

  const pay = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      nameField.current?.focus();
      return;
    }
    if (section.current) glide(topOf(section.current), 0.45);
    (document.activeElement as HTMLElement | null)?.blur();
    link.current.pay();
  };
  const closerNow = (on: boolean) => {
    link.current.closer = on;
    setCloser(on);
  };
  const paying = stage === "paying";
  const atForm = stage === "idle" || paying;
  const printed = stage === "take" || stage === "done";
  const controls = printed && low;
  const said = paying ? "Processing the demo payment." : stage === "printing" ? "Printing your boarding pass." : stage === "take" ? "Your boarding pass is ready below the screen." : "";

  return (
    <section ref={section} id="checkout" tabIndex={-1} aria-label="Checkout" className={`relative outline-none ${long ? "h-[200svh] min-h-[72rem]" : "h-svh min-h-[36rem]"}`}>
      <div ref={pinned} className="veil-sky sticky top-0 h-svh min-h-[36rem] overflow-clip">
      <div ref={host} className="absolute inset-0 touch-pan-y select-none">
        {near && <KioskScene link={link} host={host} paused={!seen} />}
      </div>

      {/* The form is drawn on the kiosk's screen (passArt.ts). These are the real
          field and button, unseen, which the scene keeps over their pictures there */}
      <form onSubmit={pay} noValidate aria-label="Check out" inert={!atForm} className="pointer-events-none absolute inset-0 z-10">
        <h2 className="sr-only">Check out</h2>
        {pass && (
          <p className="sr-only">
            {pass.fromCity} to {pass.toCity}, {CABIN_NAME[pass.cabin]}, seat {pass.seat}, total {total}. Demo checkout, no payment is taken.
          </p>
        )}
        <input
          ref={nameField}
          value={name}
          maxLength={32}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-label="Passenger name"
          disabled={paying}
          onChange={(e) => setName(e.target.value)}
          onFocus={() => (link.current.form.focus = "name")}
          onBlur={() => (link.current.form.focus = null)}
          style={{ display: "none" }}
          className="pointer-events-auto absolute left-0 top-0 cursor-text border-0 bg-transparent p-0 text-base text-transparent caret-transparent outline-none selection:bg-transparent"
        />
        <button
          ref={payButton}
          type="submit"
          aria-label="Pay and print"
          disabled={!live || paying}
          onFocus={() => (link.current.form.focus = "pay")}
          onBlur={() => (link.current.form.focus = null)}
          onPointerEnter={() => (link.current.form.hover = true)}
          onPointerLeave={() => (link.current.form.hover = false)}
          style={{ display: "none" }}
          className="pointer-events-auto absolute left-0 top-0 cursor-pointer border-0 bg-transparent p-0 outline-none"
        />
      </form>
      <p role="status" className="sr-only">
        {said}
      </p>

      {/* Once it is out of the printer, and the view is down there with it */}
      <div
        aria-hidden={!controls}
        inert={!controls}
        className={`absolute inset-x-3 bottom-3 z-10 flex flex-wrap items-center justify-center gap-x-5 gap-y-3 transition-[translate,opacity] duration-500 ease-out [@media(min-aspect-ratio:5/4)]:inset-x-auto [@media(min-aspect-ratio:5/4)]:bottom-auto [@media(min-aspect-ratio:5/4)]:right-[6vw] [@media(min-aspect-ratio:5/4)]:top-1/2 [@media(min-aspect-ratio:5/4)]:w-56 [@media(min-aspect-ratio:5/4)]:-translate-y-1/2 [@media(min-aspect-ratio:5/4)]:flex-col [@media(min-aspect-ratio:5/4)]:items-stretch ${
          controls ? "" : "pointer-events-none translate-y-8 opacity-0"
        }`}
      >
        <p className="hidden font-display text-[1.7rem] font-extrabold italic leading-[1.05] tracking-[-0.03em] text-cream-light [text-shadow:2px_2px_0_var(--color-navy)] [@media(min-aspect-ratio:5/4)]:block">
          {stage === "take" ? "Grab your pass" : "Safe flight"}
        </p>
        <button type="button" className="btn-slant justify-center text-[0.78rem] sm:text-sm" onClick={() => closerNow(!closer)}>
          <span>{closer ? "Let go" : "Look closer"}</span>
        </button>
        <button
          type="button"
          className="btn-slant justify-center text-[0.78rem] sm:text-sm"
          onClick={() => {
            const picture = link.current.picture();
            if (!picture) return;
            if (picture === sheet) window.print();
            else setSheet(picture);
          }}
        >
          <span>Print</span>
        </button>
        <button
          type="button"
          className="btn-slant justify-center text-[0.78rem] sm:text-sm"
          onClick={() => {
            closerNow(false);
            // Back up to the screen first; the section shrinks once it is there
            if (section.current) glide(topOf(section.current), 0.9, () => link.current.again());
          }}
        >
          <span>New pass</span>
        </button>
      </div>

      {sheet &&
        createPortal(
          <div id="pass-print">
            {/* eslint-disable-next-line @next/next/no-img-element -- made in the browser, just now */}
            <img alt="Your boarding pass" src={sheet} onLoad={() => window.print()} />
          </div>,
          document.body,
        )}
      </div>
    </section>
  );
}
