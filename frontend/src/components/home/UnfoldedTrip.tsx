"use client";

// "One trip, unfolded" and "Tokyo, day by day", told as one scene that holds
// still (sticky) while the page scrolls on through a tall section:
//
//   1. arriving  the itinerary comes in folded like a booklet and unfolds
//   2. reading   it lies open: drag it, point at a page (it comes towards
//                you), click to read it flat (ItineraryReader.tsx)
//   3. approach  the airliner leaves its approach and comes straight at the
//                camera; its wind catches the paper and blows it away
//   4. arrived   the plane fills the view, and the day-by-day journal sits
//                just under its nose (FoldScene.tsx reports where that is)
//
// Everything is read from how far the section has been scrolled, so it runs
// backwards too.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { airportByCode } from "@/data/airports";
import DriftClouds from "./DriftClouds";
import type { FoldProgress } from "./FoldScene";
import ItineraryPreview from "./ItineraryPreview";
import ItineraryReader from "./ItineraryReader";
import TravelJournal from "./TravelJournal";
import { setTrip } from "./trip";
import "./UnfoldedTrip.css";

// Each step as a stretch of the section's scroll: 0 when its top comes up from
// the bottom of the window, 1 when its end leaves it (the scene holds still
// from about 0.22, when the section's top reaches the top of the window)
// The landing starts as the itinerary finishes opening; the plane rolls up
// behind the paper before its wake blows it away, and the journal comes in
// as the paper clears
const UNFOLD: [number, number] = [0.04, 0.34];
const INTRO_OUT: [number, number] = [0.48, 0.56];
const APPROACH: [number, number] = [0.34, 0.76];
const WIND: [number, number] = [0.53, 0.66];
const JOURNAL: [number, number] = [0.64, 0.71];

const step = (v: number, [a, b]: [number, number]) => {
  const x = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

type Vars = CSSProperties & Record<`--${string}`, string | number>;

export default function UnfoldedTrip() {
  // The page open in the reader, or null
  const [reading, setReading] = useState<number | null>(null);
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const nose = useRef<HTMLDivElement>(null);
  const progress = useRef<FoldProgress>({ unfold: 0, wind: 0, approach: 0 });
  // The paper has blown away / the journal is up: what can be used changes
  const [gone, setGone] = useState(false);
  const [arrived, setArrived] = useState(false);

  useEffect(() => {
    const sec = section.current;
    const el = stage.current;
    if (!sec || !el) return;
    let frame = 0;
    let near = true;
    let lastIntro = "1";
    let lastJournal = "0";
    const read = () => {
      frame = 0;
      const box = sec.getBoundingClientRect();
      const at = (window.innerHeight - box.top) / Math.max(1, box.height);
      const c = progress.current;
      c.unfold = step(at, UNFOLD);
      c.wind = step(at, WIND);
      c.approach = step(at, APPROACH);
      const journal = step(at, JOURNAL);
      const nextIntro = (1 - step(at, INTRO_OUT)).toFixed(3);
      const nextJournal = journal.toFixed(3);
      if (nextIntro !== lastIntro) {
        lastIntro = nextIntro;
        el.style.setProperty("--intro", nextIntro);
      }
      if (nextJournal !== lastJournal) {
        lastJournal = nextJournal;
        el.style.setProperty("--journal", nextJournal);
      }
      setGone(c.wind > 0.3);
      setArrived(journal > 0.5);
    };
    const later = () => {
      if (near && !frame) frame = requestAnimationFrame(read);
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        near = entry.isIntersecting;
        if (near && !frame) frame = requestAnimationFrame(read);
      },
      { rootMargin: "250px 0px" },
    );
    observer.observe(sec);
    read();
    window.addEventListener("scroll", later, { passive: true });
    window.addEventListener("resize", later, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", later);
      window.removeEventListener("resize", later);
    };
  }, []);

  const planTokyo = () => {
    const tokyo = airportByCode("HND");
    if (tokyo) setTrip({ tab: "flight", to: tokyo, field: "to" });
  };

  return (
    <section
      ref={section}
      id="unfolded"
      tabIndex={-1}
      aria-labelledby="unfolded-title"
      className="journey-section relative isolate text-navy outline-none"
    >
      <div ref={stage} className="journey-stage" style={{ "--intro": 1, "--journal": 0 } as Vars}>
        {/* Kept high, well above the airport and its tarmac */}
        <DriftClouds lanes={[{ layer: "far", top: "4%", delay: 300 }, { layer: "mid", top: "9%", delay: 170 }]} />
        <div aria-hidden className="journey-airport">
          {/* eslint-disable-next-line @next/next/no-img-element -- preoptimized transparent panorama */}
          <img src="/art/home/arrival-airport.webp" width={1774} height={887} alt="" loading="lazy" decoding="async" />
        </div>

        <ItineraryPreview onOpen={setReading} progress={progress} nose={nose} gone={gone} />

        <header inert={gone} className="journey-intro">
          <h2 id="unfolded-title" className="journey-title font-display font-extrabold uppercase italic text-white">
            One trip,<br />unfolded
          </h2>
          <p className="journey-lede mt-4 max-w-md leading-relaxed">
            Link your flights, hotel nights, and daily stops in one folding itinerary you can edit or export as a PDF.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 sm:gap-x-6">
            <a href="#plan" onClick={planTokyo} className="btn-slant text-xs sm:text-sm">
              <span>
                Start a trip
                <svg aria-hidden viewBox="0 0 20 12" className="h-[0.8em] w-[1.35em]" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M0 6h17M12 1l5 5-5 5" />
                </svg>
              </span>
            </a>
            <button type="button" onClick={() => setReading(0)} className="btn-slant-ghost cursor-pointer text-xs text-white sm:text-sm">
              Read the itinerary
            </button>
          </div>
        </header>

        {/* Under the plane's nose once it has come in (--nose-x / --nose-y from FoldScene.tsx) */}
        <div ref={nose} inert={!arrived} className={`journey-nose ${arrived ? "is-arrived" : ""}`}>
          <TravelJournal />
        </div>
      </div>
      <ItineraryReader page={reading} onPage={setReading} onClose={() => setReading(null)} />
    </section>
  );
}
