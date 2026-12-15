"use client";

// The home page's opening scroll story on a 3D canvas (StoryCanvas), played on
// a stage that stays pinned from the poster to the start of Featured Routes:
//
//   top     the poster. Text sits on the frame exactly where the concept has
//           it; scrolling clears it, and the plane flies on as the camera
//           sinks into the hero's clouds until they fill the window
//   #plan   the end of the move: those clouds have blown apart over the world
//           map (WorldMap.tsx), a little plane has landed there and the search
//           panel (TripPanel.tsx) is docked beside it (with CabinView and
//           CityView opening in place over it).
//   #trips  the deck covers the map, then lifts over Featured Routes and
//           scrolls away with the top of that section.
import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { preload } from "react-dom";
import { CABIN_MODEL } from "@/components/scene/cabinShape";
import { HERO_IMAGES, HERO_MODEL } from "./heroClouds";
import { AWAY, DOCK, EXIT_SWAP, LIVE, PART, POSTER_END, TAG, UNDER, ease, exitClose, exitOpen, story, unit } from "./story";
import CabinView from "./CabinView";
import TripPanel from "./TripPanel";
import WorldMap from "./WorldMap";
import { heroNose } from "./heroNose";
import { getTrip, setTrip, subscribeTrip, useSearchOpen, type Tab } from "./trip";
import { airportByCode, type Airport } from "@/data/airports";

// The canvas only exists in the browser (WebGPU)
const StoryCanvas = dynamic(() => import("./StoryCanvas"), { ssr: false });
// CityView (MapLibre GL + its stylesheet) only mounts once a hotel search opens.
const CityView = dynamic(() => import("./CityView"), { ssr: false });
if (typeof window !== "undefined") void import("./StoryCanvas");

const FRAME_BOX: CSSProperties = {
  position: "absolute",
  left: "50%",
  top: "50%",
  width: "max(100%, calc(100dvh * 16 / 9))",
  aspectRatio: "16 / 9",
  transform: "translate(-50%, -50%)",
  containerType: "size",
};

const HERO_GONE = 0.55;

type Vars = Record<`--${string}`, string | number>;
type Phase = "poster" | "flying" | "covered" | "live";
type Exit = "map" | "closing" | "opening" | "past";

const CARRY_FROM = 0.004;
const CARRY_AFTER = 90;
const CARRY_TIME = 3400;
const CARRY_LEAST = 700;
const LINK_MOST = 1800;

export default function HomeStory({ airports }: { airports: Airport[] }) {
  for (const href of HERO_IMAGES) preload(href, { as: "image", crossOrigin: "anonymous" });
  preload(HERO_MODEL, { as: "fetch", crossOrigin: "anonymous" });
  const root = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const plan = useRef<HTMLDivElement>(null);
  const cloudBackdrop = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>("poster");
  const [parted, setParted] = useState(false);
  const [exit, setExit] = useState<Exit>("map");
  const searchOpen = useSearchOpen();
  const [cityMounted, setCityMounted] = useState(false);
  if (searchOpen && !cityMounted) setCityMounted(true);
  if (phase === "covered" || phase === "live") preload(CABIN_MODEL, { as: "fetch", crossOrigin: "anonymous" });

  useEffect(() => {
    const el = root.current;
    const pin = stage.current;
    const mapAnchor = plan.current;
    const backdrop = cloudBackdrop.current;
    if (!el || !pin || !mapAnchor || !backdrop) return;
    const getLayout = () => {
      const bottom = el.offsetHeight;
      return { plan: mapAnchor.offsetTop, trips: bottom - pin.offsetHeight, bottom };
    };
    let layout = getLayout();
    let frame = 0;
    let rest = 0;
    let touching = false;
    let before = window.scrollY;
    let stableScroll = before;
    let down = false;
    let lastProgress = -1;
    let lastExit = -1;
    let wasPast = false;
    let lastClear = "0";
    let lastDock = "0";
    let lastAway = "0";
    let lastCoverage = "0";
    const measure = () => {
      frame = 0;
      const y = window.scrollY;
      stableScroll = y;
      const p = unit(y / Math.max(1, layout.plan));
      const q = unit((y - layout.plan) / Math.max(1, layout.trips - layout.plan));
      const past = y >= layout.bottom;
      story.p = p;
      story.q = q;
      if (p !== lastProgress) {
        lastProgress = p;
        const clear = unit(p / POSTER_END);
        const nextClear = clear.toFixed(4);
        const nextDock = ease((p - DOCK[0]) / (DOCK[1] - DOCK[0])).toFixed(4);
        const nextAway = ease((p - AWAY[0]) / (AWAY[1] - AWAY[0])).toFixed(4);
        if (nextClear !== lastClear) {
          lastClear = nextClear;
          el.style.setProperty("--clear", nextClear);
        }
        if (nextDock !== lastDock) {
          lastDock = nextDock;
          el.style.setProperty("--dock", nextDock);
        }
        if (nextAway !== lastAway) {
          lastAway = nextAway;
          el.style.setProperty("--away", nextAway);
        }
        setParted(p >= PART[1]);
        setPhase(p >= LIVE ? "live" : p >= UNDER ? "covered" : clear < HERO_GONE ? "poster" : "flying");
      }
      if (q !== lastExit || past !== wasPast) {
        lastExit = q;
        wasPast = past;
        // Fill the gaps between sprites while the scenes swap under the deck.
        const coverage = ease((exitClose(q) - 0.72) / 0.28) * (1 - ease(exitOpen(q) / 0.24));
        const nextCoverage = coverage.toFixed(3);
        if (nextCoverage !== lastCoverage) {
          lastCoverage = nextCoverage;
          backdrop.style.opacity = nextCoverage;
        }
        setExit(past ? "past" : q >= EXIT_SWAP ? "opening" : q > 0 ? "closing" : "map");
      }
    };
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let going = 0;
    const stop = () => {
      cancelAnimationFrame(going);
      going = 0;
    };
    const page = document.documentElement;
    const originalOverflow = page.style.overflow;
    let detail = false;
    const watchDetail = subscribeTrip(() => {
      const trip = getTrip();
      const next = trip.cabinOpen || !!trip.search;
      if (detail === next) return;
      detail = next;
      stop();
      clearTimeout(rest);
      el.toggleAttribute("data-map-detail", next);
      page.style.overflow = next ? "hidden" : originalOverflow;
      window.scrollTo({ left: 0, top: layout.plan, behavior: "instant" });
    });
    const glide = (to: number, most = Infinity) => {
      const from = window.scrollY;
      const time = Math.min(most, Math.max(CARRY_LEAST, (CARRY_TIME * Math.abs(to - from)) / Math.max(1, layout.plan)));
      const began = performance.now();
      const step = (now: number) => {
        const t = unit((now - began) / time);
        const k = t * t * (3 - 2 * t);
        window.scrollTo({ top: from + (to - from) * k, behavior: "instant" });
        going = t < 1 ? requestAnimationFrame(step) : 0;
      };
      going = requestAnimationFrame(step);
    };
    const carry = () => {
      if (detail || touching || calm || going) return;
      if (window.scrollY >= layout.trips - 2) return;
      const { p, q } = story;
      if (q > 0) {
        if (q <= CARRY_FROM || q >= 1 - CARRY_FROM) return;
        // Between #plan and #trips: finish crossing the clouds the way you
        // were scrolling, so scrolling up from Featured Routes lands on the map
        glide(down ? layout.trips : layout.plan, LINK_MOST);
        return;
      }
      if (p <= CARRY_FROM || p >= 1 - CARRY_FROM) return;
      glide(down ? layout.plan : 0);
    };
    const request = () => {
      if (window.scrollY !== before) down = window.scrollY > before;
      before = window.scrollY;
      if (!frame) frame = requestAnimationFrame(measure);
      clearTimeout(rest);
      if (!going) rest = window.setTimeout(carry, CARRY_AFTER);
    };
    const touch = (e: TouchEvent) => {
      touching = e.touches.length > 0;
      if (touching) stop();
      else request();
    };
    const wheel = (e: WheelEvent) => {
      if (going && e.deltaY > 0 !== down) stop();
    };
    const key = (e: KeyboardEvent) => {
      if (going && ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(e.key)) stop();
    };
    const resize = () => {
      const previous = layout;
      layout = getLayout();
      if (layout.plan !== previous.plan || layout.trips !== previous.trips) {
        stop();
        let want = layout.trips + stableScroll - previous.trips;
        if (stableScroll <= previous.plan) {
          want = (stableScroll / Math.max(1, previous.plan)) * layout.plan;
        } else if (stableScroll < previous.trips) {
          const progress = (stableScroll - previous.plan) / Math.max(1, previous.trips - previous.plan);
          want = layout.plan + progress * (layout.trips - layout.plan);
        }
        if (Math.abs(window.scrollY - want) > 1) window.scrollTo({ top: want, behavior: "instant" });
        before = window.scrollY;
      }
      request();
    };
    const after = (hash: string) => {
      const target = hash.length > 1 ? document.getElementById(hash.slice(1)) : null;
      return target && !el.contains(target) ? target : null;
    };
    const arrive = (el: HTMLElement, smooth: boolean) => {
      stop();
      clearTimeout(rest);
      const to = el.getBoundingClientRect().top + window.scrollY;
      down = to > window.scrollY;
      el.focus({ preventScroll: true });
      if (smooth && !calm) glide(to, LINK_MOST);
      else window.scrollTo({ top: to, behavior: "instant" });
    };
    const link = (e: MouseEvent) => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !(e.target instanceof Element)) return;
      if (e.target.closest('a[href="/"]')) {
        if (detail) setTrip({ cabinOpen: false, search: null });
        stop();
        clearTimeout(rest);
        down = false;
        if (calm) window.scrollTo({ top: 0, behavior: "instant" });
        else if (window.scrollY > 1) glide(0, LINK_MOST);
        return;
      }
      if (e.defaultPrevented) return;
      const a = e.target.closest<HTMLAnchorElement>('a[href^="/#"], a[href^="#"]');
      const el = a && after(a.hash);
      if (!a || !el) return;
      e.preventDefault();
      if (detail) setTrip({ cabinOpen: false, search: null });
      window.history.pushState(null, "", a.hash);
      arrive(el, true);
    };
    const hash = () => {
      const el = after(window.location.hash);
      if (el) arrive(el, true);
    };
    measure();
    const opened = after(window.location.hash);
    if (opened) arrive(opened, false);
    else if (window.location.hash === "#plan" && window.scrollY < 4) {
      // "Plan" on another page: the browser looked for the map before this
      // section had its height, and stayed at the top
      down = true;
      window.scrollTo({ top: layout.plan, behavior: "instant" });
    }
    document.addEventListener("click", link);
    window.addEventListener("hashchange", hash);
    window.addEventListener("scroll", request, { passive: true });
    // Viewport units can settle after the window's resize event.
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    window.addEventListener("touchstart", touch, { passive: true });
    window.addEventListener("touchend", touch, { passive: true });
    window.addEventListener("touchcancel", touch, { passive: true });
    window.addEventListener("wheel", wheel, { passive: true });
    window.addEventListener("keydown", key);
    return () => {
      watchDetail();
      if (detail) page.style.overflow = originalOverflow;
      stop();
      document.removeEventListener("click", link);
      window.removeEventListener("hashchange", hash);
      window.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", key);
      cancelAnimationFrame(frame);
      clearTimeout(rest);
      window.removeEventListener("scroll", request);
      observer.disconnect();
      window.removeEventListener("touchstart", touch);
      window.removeEventListener("touchend", touch);
      window.removeEventListener("touchcancel", touch);
    };
  }, []);

  const live = phase === "live";
  const left = exit === "opening" || exit === "past";
  const onMap = live && !left;
  const crossing = exit !== "map";
  return (
    <section ref={root} aria-labelledby="hero-title" className="story relative -mb-[100dvh] h-[calc(300svh_+_100dvh)] bg-cream" style={{ "--clear": 0, "--dock": 0, "--away": 0 } as Vars}>
      <h1 id="hero-title" className="sr-only">
        Contrail: go further
      </h1>
      {/* The last viewport overlaps #trips, so the stage stays pinned through
          the reveal and the cloud canopy leaves with the section's top edge. */}
      <div ref={stage} className={`sticky top-0 z-20 h-dvh overflow-clip [overflow-anchor:none] ${left ? "pointer-events-none" : ""}`}>
        {/* Hide the whole planner at the swap, including the ticket's visibility transition. */}
        <div inert={left} className={`absolute inset-0 bg-sky ${left ? "invisible opacity-0" : ""}`}>
          <WorldMap airports={airports} shown={(phase === "covered" || live) && !left} live={onMap} />
          <Hero shown={phase === "poster"} />
          <CabinView live={onMap} />
          <TripPanel airports={airports} docked={onMap} />
          {cityMounted && <CityView live={onMap} />}
        </div>
        <div ref={cloudBackdrop} aria-hidden className="pointer-events-none absolute inset-0 z-[6] bg-lavender-light opacity-0" />
        <StoryCanvas rest={parted && !crossing} crossing={crossing} away={exit === "past"} />
      </div>
      <div id="plan" ref={plan} aria-hidden className="pointer-events-none absolute inset-x-0 top-[200svh] h-dvh" />
    </section>
  );
}

/* ------------------------------------------------------------------ hero */

function Book({ tab, className, children }: { tab: Tab; className: string; children: string }) {
  return (
    <a href="#plan" className={`btn-slant ${className}`} onClick={() => setTrip({ tab })}>
      <span>
        {children} <Arrow />
      </span>
    </a>
  );
}

function Hero({ shown }: { shown: boolean }) {
  const [wide, setWide] = useState<boolean | null>(null);
  useEffect(() => {
    const media = window.matchMedia("(min-aspect-ratio: 5/4)");
    const update = () => setWide(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const wideActive = shown && wide === true;
  const narrowActive = shown && wide === false;
  return (
    <div inert={!shown} className="absolute inset-0 z-[2]">
      <div className="absolute inset-0 hidden [@media(min-aspect-ratio:5/4)]:block">
        <div style={FRAME_BOX}>
          <div
            className="absolute"
            style={{
              left: `${TAG.left * 100}%`,
              top: `${TAG.top * 100}%`,
              opacity: "calc(1 - var(--clear) * 1.6)",
              transform: `translateY(calc(var(--clear) * -11cqh)) rotate(${-TAG.tilt}deg)`,
              transformOrigin: "left top",
            }}
          >
            <p
              aria-hidden
              className="invisible font-display font-extrabold uppercase italic leading-[0.9] tracking-[-0.01em]"
              style={{ fontSize: `${TAG.size * 100}cqw` }}
            >
              Go
              <br />
              further
            </p>
            <span aria-hidden className="mt-[0.5cqw] block h-[0.42cqw] w-[8.4cqw] -skew-x-[20deg] bg-magenta" />
            <Pitch className="mt-[0.85cqw]" style={{ fontSize: "1.02cqw" }} />
            <NextStop shown={wideActive} className="mt-[0.95cqw]" style={{ fontSize: "0.74cqw" }} />
            <div className="mt-[1.45cqw] flex flex-col items-start gap-[1.15cqw]" style={{ fontSize: "1.18cqw" }}>
              <Book tab="flight" className="ml-[3cqw]">Plan a flight</Book>
              <Book tab="hotel" className="ml-[1.9cqw]">Book a room</Book>
            </div>
          </div>
        </div>
        <Telemetry shown={wideActive} />
        <div className="absolute bottom-8 left-5 sm:left-10" style={{ opacity: "calc(1 - var(--clear) * 1.6)" }}>
          <ScrollCue />
        </div>
      </div>

      <div className="absolute inset-0 flex flex-col justify-between [@media(min-aspect-ratio:5/4)]:hidden">
        <div className="px-6 pt-24" style={{ opacity: "calc(1 - var(--clear) * 1.6)" }}>
          <p
            aria-hidden
            className="font-display text-2xl font-extrabold uppercase italic leading-[0.9] text-cream [text-shadow:0_1px_8px_rgb(31_62_128/0.55)]"
          >
            Go
            <br />
            further
          </p>
          <span aria-hidden className="mt-2 block h-1.5 w-24 -skew-x-[20deg] bg-magenta" />
          <Pitch className="mt-2.5 text-sm" />
          <NextStop shown={narrowActive} className="mt-3 text-[0.6rem]" />
        </div>
        <div className="flex items-end justify-between gap-4 px-6 pb-10" style={{ opacity: "calc(1 - var(--clear) * 1.6)" }}>
          <div className="flex flex-col items-start gap-3.5">
            <Book tab="flight" className="ml-3 text-sm">Plan a flight</Book>
            <Book tab="hotel" className="text-sm">Book a room</Book>
          </div>
          <ScrollCue compact />
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- pieces */

/** The one line under the title that says what Contrail is */
function Pitch({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return (
    <p
      className={`max-w-[21em] font-body font-semibold leading-snug text-cream-light [text-shadow:0_1px_8px_rgb(31_62_128/0.6)] ${className}`}
      style={style}
    >
      Flights, hotels and day-by-day itineraries, planned together in one place.
    </p>
  );
}

const NEXT_STOPS = ["HND", "LIS", "CAI", "KEF", "CPT", "EZE", "HNL", "SYD", "DPS"]
  .map((code) => airportByCode(code))
  .filter((a): a is Airport => !!a);
const NEXT_STOP_MS = 3600;

const calmMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function NextStop({ shown, className = "", style }: { shown: boolean; className?: string; style?: CSSProperties }) {
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!shown || held || calmMotion()) return;
    const timer = window.setInterval(() => setAt((i) => (i + 1) % NEXT_STOPS.length), NEXT_STOP_MS);
    return () => window.clearInterval(timer);
  }, [shown, held]);
  const stop = NEXT_STOPS[at];
  if (!stop) return null;
  return (
    <a
      href="#plan"
      className={`next-stop group flex w-max items-stretch border-[1.5px] border-navy bg-cream-light text-navy shadow-[0.18em_0.18em_0_var(--color-magenta)] ${className}`}
      style={style}
      aria-label={`Plan a flight to ${stop.city}`}
      onClick={() => {
        const { from, to } = getTrip();
        setTrip({ tab: "flight", from: stop === from ? to : from, to: stop, field: "to" });
      }}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <span aria-hidden className="flex items-center bg-magenta px-[0.75em] font-display font-bold uppercase italic tracking-[0.14em] text-cream-light">
        Next stop
      </span>
      <span aria-hidden className="border-l-[1.5px] border-dashed border-navy" />
      <span aria-hidden key={stop.code} className="next-stop-city flex min-w-[13em] items-baseline justify-between gap-[0.6em] px-[0.8em] py-[0.35em]">
        <span className="font-display text-[1.35em] font-extrabold uppercase italic leading-none tracking-[-0.01em] transition-colors group-hover:text-magenta-deep">
          {stop.city}
        </span>
        <span className="font-mono text-[0.95em] font-normal tracking-[0.12em] text-navy-soft">{stop.code}</span>
      </span>
    </a>
  );
}

// Sits below the hero buttons (the pitch line pushed them down), clear of their drop shadow
const READOUT = { x: 75.2, y: 62.8 };
const FLY_X = 1.3 * Math.cos((5.7 * Math.PI) / 180) * 100;
const FLY_Y = 1.3 * Math.sin((5.7 * Math.PI) / 180) * 100;
function Telemetry({ shown }: { shown: boolean }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!shown || calmMotion()) return;
    const timer = window.setInterval(() => setTick((t) => t + 1), 1700);
    return () => window.clearInterval(timer);
  }, [shown]);

  const ring = useRef<SVGCircleElement>(null);
  const line = useRef<SVGPolylineElement>(null);
  const readout = useRef<HTMLDListElement>(null);
  useEffect(() => {
    if (!shown) return;
    let frame = 0;
    let last = "";
    let rect: DOMRect | undefined;
    let progress = -1;
    const resize = () => {
      rect = undefined;
    };
    window.addEventListener("resize", resize);
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const c = ring.current;
      const l = line.current;
      if (!rect || progress !== story.p) {
        rect = readout.current?.getBoundingClientRect();
        progress = story.p;
      }
      const r = rect;
      if (!c || !l || !r) return;
      const frameWidth = Math.max(window.innerWidth, (window.innerHeight * 16) / 9);
      const radius = 0.0032 * frameWidth;
      const { x, y, seen } = heroNose;
      const toward = Math.atan2(r.top - y, r.left - x);
      const startX = x + Math.cos(toward) * radius;
      const startY = y + Math.sin(toward) * radius;
      const cornerX = r.left - 0.006 * frameWidth;
      const cornerY = r.top - 0.0011 * frameWidth;
      const key = `${seen}|${x.toFixed(1)}|${y.toFixed(1)}|${r.left.toFixed(1)}|${r.top.toFixed(1)}`;
      if (key === last) return;
      last = key;
      c.setAttribute("visibility", seen ? "visible" : "hidden");
      l.setAttribute("visibility", seen ? "visible" : "hidden");
      c.setAttribute("cx", x.toFixed(1));
      c.setAttribute("cy", y.toFixed(1));
      c.setAttribute("r", radius.toFixed(2));
      c.setAttribute("stroke-width", (0.0007 * frameWidth).toFixed(2));
      l.setAttribute("points", `${startX.toFixed(1)},${startY.toFixed(1)} ${cornerX.toFixed(1)},${cornerY.toFixed(1)} ${(r.left - 0.0015 * frameWidth).toFixed(1)},${cornerY.toFixed(1)}`);
      l.setAttribute("stroke-width", (0.0006 * frameWidth).toFixed(2));
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    };
  }, [shown]);

  const alt = 32000 + Math.round(Math.sin(tick * 1.3) * 2) * 10;
  const speed = 487 + Math.round(Math.sin(tick * 0.7 + 1) * 1.4);
  const rows: [string, string][] = [
    ["ALT", `${alt.toLocaleString("en-US")} FT`],
    ["HDG", "084°"],
    ["GS", `${speed} KT`],
  ];
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0" style={{ opacity: "calc(1 - var(--clear) * 2.2)" }}>
      <svg className="absolute inset-0 size-full overflow-visible">
        <circle ref={ring} visibility="hidden" fill="none" stroke="var(--color-cream-light)" />
        <polyline ref={line} visibility="hidden" fill="none" stroke="var(--color-cream-light)" strokeOpacity="0.85" />
      </svg>
      <div style={FRAME_BOX}>
        <dl
          ref={readout}
          className="absolute font-mono font-normal uppercase leading-[1.55] tracking-[0.14em] text-cream-light [text-shadow:0_0_0.6em_rgb(31_62_128/0.6)]"
          style={{
            left: `${READOUT.x}%`,
            top: `${READOUT.y}%`,
            fontSize: "0.64cqw",
            transform: `translate(calc(var(--away) * ${FLY_X.toFixed(2)}vw), calc(var(--away) * ${FLY_Y.toFixed(2)}vw))`,
          }}
        >
          {rows.map(([label, value]) => (
            <div key={label} className="flex gap-[1.1em]">
              <dt className="w-[2.6em] opacity-70">{label}</dt>
              <dd className="tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

function ScrollCue({ compact = false }: { compact?: boolean }) {
  return (
    <a href="#plan" className="scroll-cue group flex items-end gap-4 text-navy">
      <span aria-hidden className="relative block h-[4.5rem] w-7 rotate-[14deg]">
        <span className="scroll-cue-trail absolute left-1/2 top-0 h-[3rem] w-[7px] -translate-x-1/2 bg-magenta" />
        <svg
          viewBox="0 0 24 24"
          className="scroll-cue-plane absolute bottom-0 left-0 size-7 rotate-180 overflow-visible"
          fill="var(--color-cream-light)"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        >
          <path d="M12 1.5l1.5 7.6L21.5 14v2.2l-8-2.1-.5 5 2.6 1.9v1.5L12 21.4l-3.6 1.1V21l2.6-1.9-.5-5-8 2.1V14l8-4.9z" />
        </svg>
      </span>
      <span className="scroll-cue-words pb-1 leading-tight">
        <span className="block font-display text-[0.8rem] font-bold uppercase tracking-[0.16em]">Scroll</span>
        {!compact && (
          <span className="block font-display text-xl font-extrabold italic tracking-[-0.03em] transition-colors group-hover:text-magenta-deep">
            The trip starts below
          </span>
        )}
      </span>
    </a>
  );
}

function Arrow() {
  return (
    <svg aria-hidden viewBox="0 0 20 12" className="h-[0.8em] w-[1.35em]" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M0 6h17M12 1l5 5-5 5" />
    </svg>
  );
}
