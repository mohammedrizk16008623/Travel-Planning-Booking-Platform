"use client";

// The map's aircraft opens its cabin in place. These are the controls positioned
// around it, using the same heading and progress as the aircraft.
import { useEffect, useRef, useState } from "react";
import { CABIN_ZONES, type CabinId } from "@/components/scene/cabinShape";
import { labelAt, restFor } from "./cabinFit";
import { cabinMotion, mapPlane, moveCabin } from "./mapPlaneState";
import { STACKED } from "./story";
import { TRIP_PANEL } from "./TripPanel";
import { CABIN_VIEW, setTrip, useCabin, useCabinOpen } from "./trip";

const SHORT: Record<CabinId, string> = { first: "First", business: "Business", premium_economy: "Premium", economy: "Economy" };

export default function CabinView({ live }: { live: boolean }) {
  const open = useCabinOpen();
  const chosen = useCabin();
  const [hover, setHover] = useState<CabinId | null>(null);

  const root = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const names = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (live) return;
    setTrip({ cabinOpen: false });
    moveCabin(false, 0, true);
    cabinMotion.pick = null;
    cabinMotion.updateLabels?.(0, 0);
  }, [live]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let w: number, h: number, panel: DOMRect | null;
    let courseOffset = 0;
    let labelOpacity = -1;
    const place = (heading: number, side?: number) => {
      const rest = restFor(w, h, panel, heading, side);
      cabinMotion.rest = rest;
      CABIN_ZONES.forEach((zone, i) => {
        const label = names.current[i];
        if (!label) return;
        const at = labelAt(rest, zone);
        label.style.translate = `calc(${at.x}px - 50%) calc(${at.y}px - 50%)`;
      });
    };
    const measure = () => {
      w = el.clientWidth;
      h = el.clientHeight;
      if (!w || !h) return;
      panel = w / h >= STACKED ? document.getElementById(TRIP_PANEL)?.getBoundingClientRect() ?? null : null;
      const course = mapPlane.heading;
      const across = !panel && Math.abs(Math.sin(course)) < 0.7;
      const current = cabinMotion.progress > 0 ? cabinMotion.rest : null;
      const heading = current?.heading ?? (across ? (Math.sin(course) > 0 ? Math.PI / 2 : -Math.PI / 2) : course);
      courseOffset = heading - course;
      place(heading, current?.side);
    };
    cabinMotion.updateLabels = (amount, dt) => {
      const rest = cabinMotion.rest;
      if (amount > 0 && rest) {
        // Follow bends in the live route while keeping the labels on the same side.
        const delta = mapPlane.heading + courseOffset - rest.heading;
        const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
        if (Math.abs(turn) > 0.0001) place(rest.heading + turn * (1 - Math.exp(-8 * dt)), rest.side);
      }
      const opacity = Math.round(Math.max(0, (amount - 0.58) / 0.42) * 1000) / 1000;
      if (words.current && opacity !== labelOpacity) {
        words.current.style.visibility = opacity > 0 ? "visible" : "hidden";
        words.current.style.opacity = String(opacity);
        labelOpacity = opacity;
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      cabinMotion.updateLabels = null;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTrip({ cabinOpen: false });
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);

  useEffect(() => {
    cabinMotion.hover = open ? hover : null;
  }, [hover, open]);

  return (
    <div
      ref={root}
      id={CABIN_VIEW}
      aria-hidden={!open}
      inert={!open}
      className="absolute inset-0 z-[4] overflow-hidden"
      style={{ pointerEvents: open ? "auto" : "none", cursor: hover ? "pointer" : undefined }}
      onPointerMove={(e) => {
        if (e.pointerType === "touch") return;
        const at = cabinMotion.pick?.(e.clientX, e.clientY);
        if (!at || at.cabin === hover) return;
        setHover(at.cabin);
      }}
      onPointerLeave={() => setHover(null)}
      onClick={(e) => {
        const at = cabinMotion.pick?.(e.clientX, e.clientY);
        if (!at) return;
        if (at.cabin) setTrip({ cabin: at.cabin });
        else if (!at.onBody && e.target === e.currentTarget) setTrip({ cabinOpen: false });
      }}
    >
      <div ref={words} className="pointer-events-none absolute inset-0" style={{ opacity: 0, visibility: "hidden" }}>
        {CABIN_ZONES.map((zone, i) => {
          const on = chosen === zone.id;
          return (
            <button
              key={zone.id}
              ref={(el) => {
                names.current[i] = el;
              }}
              type="button"
              aria-pressed={on}
              aria-label={zone.label}
              onClick={(e) => {
                e.stopPropagation();
                setTrip({ cabin: zone.id });
              }}
              onPointerEnter={() => setHover(zone.id)}
              onFocus={() => setHover(zone.id)}
              onBlur={() => setHover(null)}
              className={`pointer-events-auto absolute left-0 top-0 -skew-x-[14deg] border-[1.5px] border-navy px-3 py-1 font-display text-[0.72rem] font-extrabold uppercase italic tracking-wide transition-colors sm:px-4 sm:py-1.5 sm:text-[0.82rem] ${
                on ? "bg-magenta text-cream shadow-[3px_3px_0_var(--color-navy)]" : hover === zone.id ? "bg-cream text-magenta-deep shadow-[3px_3px_0_var(--color-magenta)]" : "bg-cream-light text-navy"
              }`}
            >
              <span className="block skew-x-[14deg]">{SHORT[zone.id]}</span>
            </button>
          );
        })}
      </div>
      {open && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setTrip({ cabinOpen: false });
          }}
          className="btn-slant absolute bottom-16 left-6 text-[0.8em] sm:left-[4vw] sm:text-sm"
        >
          <span>
            <svg aria-hidden viewBox="0 0 20 12" className="h-[0.8em] w-[1.35em]" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M20 6H3M8 1 1.5 6l5 5" />
            </svg>
            Back to map
          </span>
        </button>
      )}
    </div>
  );
}
