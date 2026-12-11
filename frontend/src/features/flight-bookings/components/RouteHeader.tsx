import "./motion.css";

import { localDay } from "../format";
import type { BookedSegment } from "../types";

export type RouteEnd = { code: string; place: string; when?: string };

/** "Cairo International Airport" → "Cairo" */
export function placeName(airport: string): string {
  return airport.replace(/\s+(International\s+)?Airport$/i, "").trim() || airport;
}

// The arc between the two codes, in the SVG's own units
const ARC = "M6 54 C 90 -6, 210 -6, 294 54";

/**
 * The route at the top of every booking step: two big airport codes and a
 * magenta arc drawn between them as the page opens, with a little plane
 * flying along it. A return trip says when it comes back underneath.
 */
export function RouteHeader({ from, to, back }: { from: RouteEnd; to: RouteEnd; back?: string }) {
  return (
    <div className="rise-in">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-end gap-3 sm:gap-6">
        <End end={from} />
        <svg viewBox="0 0 300 60" className="mb-5 h-auto w-full overflow-visible sm:mb-7" aria-hidden>
          <path d={ARC} fill="none" stroke="var(--color-navy)" strokeOpacity="0.22" strokeWidth="2" strokeDasharray="2 6" strokeLinecap="round" />
          <path d={ARC} fill="none" stroke="var(--color-magenta)" strokeWidth="3" strokeLinecap="round" pathLength={1} className="route-draw" />
          <circle cx="6" cy="54" r="4" fill="var(--color-cream-light)" stroke="var(--color-navy)" strokeWidth="2" />
          <circle cx="294" cy="54" r="4" fill="var(--color-navy)" />
          <g>
            <path
              transform="translate(-12 -12)"
              fill="var(--color-navy)"
              d="M21 12c0-.8-.7-1.3-1.5-1.3H15L10 3H8l2.5 7.7H6L4.3 8.5H3l1 3.5-1 3.5h1.3L6 13.3h4.5L8 21h2l5-7.7h4.5c.8 0 1.5-.5 1.5-1.3z"
            />
            <animateMotion dur="1.85s" fill="freeze" rotate="auto" calcMode="spline" keyPoints="0;0;1" keyTimes="0;0.14;1" keySplines="0 0 1 1;0.6 0 0.2 1" path={ARC} />
          </g>
        </svg>
        <End end={to} right />
      </div>
      {back && <p className="mt-1 text-right text-xs font-bold uppercase tracking-[0.14em] text-navy/60">↺ {back}</p>}
    </div>
  );
}

function End({ end, right = false }: { end: RouteEnd; right?: boolean }) {
  return (
    <div className={right ? "text-right" : ""}>
      <p className="text-[0.7rem] font-bold uppercase tracking-[0.14em] text-navy/60">{end.place}</p>
      <p className="font-display text-4xl font-extrabold italic leading-[0.95] tracking-[-0.05em] text-navy sm:text-7xl">{end.code}</p>
      {end.when && <p className="mt-1 text-xs font-semibold text-navy/70 sm:text-sm">{end.when}</p>}
    </div>
  );
}

/** The route header's ends for a booking: its first leg, and when it comes back */
export function routeOf(segments: BookedSegment[]): { from: RouteEnd; to: RouteEnd; back?: string } {
  const [out, ret] = segments;
  return {
    from: { code: out.origin.iata, place: out.origin.city ?? placeName(out.origin.name), when: `${localDay(out.departureLocal.date)} · ${out.departureLocal.time}` },
    to: { code: out.destination.iata, place: out.destination.city ?? placeName(out.destination.name), when: `${localDay(out.arrivalLocal.date)} · ${out.arrivalLocal.time}` },
    back: ret ? `Back ${localDay(ret.departureLocal.date)} · ${ret.airline.name} ${ret.flightNumber}` : undefined,
  };
}
