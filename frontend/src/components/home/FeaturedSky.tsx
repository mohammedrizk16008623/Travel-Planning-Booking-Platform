"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { isLowEnd } from "@/components/scene/perfTier";
import LiquidSky from "./LiquidSky";
import "./FeaturedSky.css";

// One sky behind Featured Routes and the Tokyo itinerary (page.tsx wraps both
// sections in it): the hero's liquid blue (LiquidSky.tsx) running down into the
// yellow, and the hero's wind (scene/SkyWind.tsx) redrawn in CSS: long, faint
// white strokes pointed at both ends, slanted upwards to the right, each
// sliding along itself while it fades in and out. The drifting clouds belong
// to each section (DriftClouds.tsx), so they stay up in its sky.

// Patches of open sky to fill with strokes, like HeroShot's WIND: x and y in %
// of the sky, angle in degrees rising to the right, length in vw.
type Patch = { x: [number, number]; y: [number, number]; count: number; angle: number; length?: [number, number] };
const PATCHES: Patch[] = [
  { x: [62, 102], y: [2, 12], count: 5, angle: 18, length: [12, 22] },
  { x: [-4, 26], y: [5, 18], count: 5, angle: 14 },
  { x: [78, 104], y: [18, 36], count: 6, angle: 16 },
  { x: [-4, 18], y: [24, 40], count: 4, angle: 14, length: [8, 16] },
  { x: [28, 78], y: [44, 54], count: 5, angle: 12, length: [8, 16] },
  { x: [60, 102], y: [53, 66], count: 6, angle: 16 },
  { x: [-4, 40], y: [55, 68], count: 5, angle: 14, length: [10, 20] },
];

// Same ranges as SkyWind: thickness (vw), peak opacity, seconds per pass
const THICK: [number, number] = [0.22, 0.6];
const PEAK: [number, number] = [0.5, 0.95];
const PASS: [number, number] = [3.5, 6.5];
const LENGTH: [number, number] = [10, 24];

// Seeded, so the server and the browser draw the same strokes
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const between = (rand: () => number, [a, b]: [number, number]) => a + (b - a) * rand();

type Vars = CSSProperties & Record<`--${string}`, string | number>;
const rand = random(11);
const STROKES: Vars[] = PATCHES.flatMap((patch) =>
  Array.from({ length: patch.count }, (_, i) => {
    const pass = between(rand, PASS);
    return {
      // Spread down the patch evenly, jittered, so they don't bunch up
      top: `${(patch.y[0] + (patch.y[1] - patch.y[0]) * ((i + 0.3 + 0.4 * rand()) / patch.count)).toFixed(2)}%`,
      left: `${between(rand, patch.x).toFixed(2)}%`,
      width: `${between(rand, patch.length ?? LENGTH).toFixed(2)}vw`,
      height: `max(2px, ${between(rand, THICK).toFixed(3)}vw)`,
      rotate: `${(-(patch.angle + (rand() - 0.5) * 6)).toFixed(1)}deg`,
      "--peak": between(rand, PEAK).toFixed(2),
      "--pass": `${pass.toFixed(2)}s`,
      "--phase": `${(-rand() * pass).toFixed(2)}s`,
    };
  }),
);

export default function FeaturedSky() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (isLowEnd()) el.setAttribute("data-low-end", "");
    const observer = new IntersectionObserver(
      ([entry]) => el.toggleAttribute("data-paused", !entry.isIntersecting),
      { rootMargin: "250px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} aria-hidden className="home-sky">
      <LiquidSky />
      {STROKES.map((style, i) => (
        <span key={i} className="home-sky-wind" style={style}>
          <svg viewBox="0 0 100 10" preserveAspectRatio="none">
            {/* A thin lens, pointed at both ends and bowed upwards, with a
                sky-blue underside so it still reads on the pale lower sky */}
            <path className="home-sky-wind-shade" d="M0 8.5 Q50 0.5 100 8.5 Q50 5.5 0 8.5Z" />
            <path d="M0 7 Q50 -1.5 100 7 Q50 3.5 0 7Z" />
          </svg>
        </span>
      ))}
    </div>
  );
}
