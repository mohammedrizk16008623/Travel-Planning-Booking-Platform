"use client";

// The folded Tokyo itinerary (FoldScene.tsx) as something to pick up: how far
// it has unfolded, the wind and the plane's run come from the scroll
// (UnfoldedTrip.tsx, through `progress`), dragging turns and tilts it, the page
// under the pointer comes towards you and is named below, and a click (or
// Enter) opens it flat to read (ItineraryReader.tsx).
import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { PAGES } from "./brochurePrint";
import type { FoldControl, FoldProgress } from "./FoldScene";

const FoldScene = dynamic(() => import("./FoldScene"), { ssr: false });

// Radians per px dragged, and how far it may turn and tilt
const TURN = 0.006;
const TILT = 0.004;
const YAW: [number, number] = [-0.5, 0.85];
const PITCH: [number, number] = [-0.55, 0.2];
// Movement that makes a press a drag instead of a click (px)
const DRAG_FROM = 6;

const clamp = (v: number, [a, b]: [number, number]) => Math.min(b, Math.max(a, v));

export default function ItineraryPreview({
  onOpen,
  progress,
  nose,
  gone,
}: {
  onOpen: (page: number) => void;
  /** How far it has unfolded, the wind and the plane's run */
  progress: RefObject<FoldProgress>;
  /** Told where the plane's nose is on screen (FoldScene.tsx) */
  nose: RefObject<HTMLElement | null>;
  /** The wind has taken the paper: nothing left to point at */
  gone: boolean;
}) {
  const preview = useRef<HTMLDivElement>(null);
  const flightPath = useRef<SVGPathElement>(null);
  const control = useRef<FoldControl>({ px: 0, py: 0, inside: false, yaw: 0, pitch: 0, calm: false });
  const press = useRef<{ id: number; x: number; y: number; yaw: number; pitch: number; dragged: boolean } | null>(null);
  const [near, setNear] = useState(false);
  const [visible, setVisible] = useState(false);
  const [hover, setHover] = useState(-1);
  // The page under the pointer as last drawn, for reading it straight after a tap
  const under = useRef(-1);
  const pickPage = (page: number) => {
    under.current = page;
    setHover(page);
  };
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const el = preview.current;
    if (!el) return;
    const approaching = new IntersectionObserver(([entry], observer) => {
      if (!entry.isIntersecting) return;
      setNear(true);
      observer.disconnect();
    }, { rootMargin: "45% 0px" });
    // Only drawn while on screen
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    approaching.observe(el);
    observer.observe(el);
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const setMotion = () => {
      control.current.calm = preference.matches;
      if (preference.matches) {
        control.current.px = 0;
        control.current.py = 0;
      }
    };
    setMotion();
    preference.addEventListener("change", setMotion);
    return () => {
      approaching.disconnect();
      observer.disconnect();
      preference.removeEventListener("change", setMotion);
    };
  }, []);

  // Focus can't stay on the paper once the wind has taken it
  useEffect(() => {
    const el = preview.current;
    if (gone && el && el === document.activeElement) el.blur();
  }, [gone]);

  const aim = (event: ReactPointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const c = control.current;
    c.inside = true;
    c.px = ((event.clientX - bounds.left) / Math.max(1, bounds.width)) * 2 - 1;
    c.py = ((event.clientY - bounds.top) / Math.max(1, bounds.height)) * 2 - 1;
  };

  const shown = hover >= 0 && !gone ? PAGES[hover] : null;
  return (
    <div className="journey-itinerary-wrap">
      <div
        ref={preview}
        role="button"
        tabIndex={gone ? -1 : 0}
        aria-hidden={gone || undefined}
        aria-label="Open the Tokyo itinerary to read it"
        className={`journey-itinerary ${gone ? "is-gone" : dragging ? "is-dragging" : hover >= 0 ? "is-reading" : ""}`}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          aim(event);
          const c = control.current;
          press.current = { id: event.pointerId, x: event.clientX, y: event.clientY, yaw: c.yaw, pitch: c.pitch, dragged: false };
        }}
        onPointerMove={(event) => {
          aim(event);
          const p = press.current;
          if (!p || p.id !== event.pointerId) return;
          const dx = event.clientX - p.x;
          const dy = event.clientY - p.y;
          if (!p.dragged && Math.hypot(dx, dy) > DRAG_FROM) {
            p.dragged = true;
            setDragging(true);
            event.currentTarget.setPointerCapture(event.pointerId);
          }
          if (!p.dragged) return;
          control.current.yaw = clamp(p.yaw + dx * TURN, YAW);
          control.current.pitch = clamp(p.pitch + dy * TILT, PITCH);
        }}
        onPointerUp={(event) => {
          const p = press.current;
          press.current = null;
          setDragging(false);
          if (!p || p.dragged) return;
          // Only a click on the paper itself opens it, not on the sky round it
          if (under.current >= 0) onOpen(under.current);
          else if (event.pointerType !== "mouse") {
            // A tap has no hover before it: give the scene a couple of frames
            // to find the page under the finger
            window.setTimeout(() => {
              if (under.current >= 0) onOpen(under.current);
              control.current.inside = false;
            }, 80);
            return;
          }
          if (event.pointerType === "touch") control.current.inside = false;
        }}
        onPointerCancel={() => {
          press.current = null;
          setDragging(false);
        }}
        onPointerLeave={() => {
          if (press.current?.dragged) return;
          const c = control.current;
          c.inside = false;
          c.px = 0;
          c.py = 0;
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onOpen(0);
          }
        }}
      >
        <svg aria-hidden className="journey-flight-path" fill="none">
          <defs>
            <linearGradient id="journal-flight-fade">
              <stop offset="0" stopColor="currentColor" />
              <stop offset=".66" stopColor="currentColor" stopOpacity=".6" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path ref={flightPath} stroke="url(#journal-flight-fade)" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
        {near && <FoldScene control={control} progress={progress} flightPath={flightPath} nose={nose} paused={!visible} onHover={pickPage} />}
      </div>
      <p aria-hidden className="journey-itinerary-hint">
        {shown && (
          <>
            <span className="text-magenta-deep">{shown.label}</span> · click to read
          </>
        )}
      </p>
    </div>
  );
}
