"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { CLOUDS } from "./heroClouds";
import "./FeaturedSky.css";

// The hero's drifting sky clouds (heroClouds.ts: the far and mid layers that
// float behind the plane) for the sky under it: the same pictures, sizes,
// spacing, haze and drift, in CSS. Each lane is one hero layer laid out twice
// over its wrap-around loop and slid left by one loop, so clouds keep coming
// in from the right. Sizes are shares of the hero's 16:9 frame height
// (--frame-h), as in the hero.

type Vars = CSSProperties & Record<`--${string}`, string | number>;

// Width over height of each picture in public/sprites/clouds
const ASPECT: Record<string, number> = {
  "far-01": 3.83, "far-02": 4.32, "far-03": 3.63, "far-04": 4.69, "far-05": 5.28, "far-06": 2.34, "far-07": 5.63, "far-08": 3.8,
  "far-09": 7.8, "far-10": 3.83, "far-11": 4.64, "far-12": 6.17, "far-13": 3.93, "far-14": 5.2, "far-15": 4.05, "far-16": 4.25,
  "mid-01": 1.71, "mid-02": 3.38, "mid-03": 1.48, "mid-04": 3.03, "mid-05": 2.68, "mid-06": 1.82, "mid-07": 5.03, "mid-08": 1.79,
  "mid-09": 2.02, "mid-10": 2.55, "mid-11": 2.29, "mid-12": 2.28,
};

const LAYERS = { far: CLOUDS[0], mid: CLOUDS[1] };

export type Lane = {
  layer: keyof typeof LAYERS;
  /** Where the lane runs, from the top of its section (any CSS length) */
  top: string;
  /** Seconds into the loop, so lanes don't line up */
  delay?: number;
};

const frame = (n: number) => `calc(${n.toFixed(4)} * var(--frame-h))`;

export default function DriftClouds({ lanes }: { lanes: Lane[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => el.toggleAttribute("data-paused", !entry.isIntersecting),
      { rootMargin: "250px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} aria-hidden className="drift-clouds">
      {lanes.map(({ layer, top, delay = 0 }, l) => {
        const { clouds, period, drift, haze } = LAYERS[layer];
        const middle = clouds.reduce((sum, c) => sum + c.y, 0) / clouds.length;
        return (
          <div
            key={l}
            className="drift-lane"
            style={{ top, "--period": period, "--drift-time": `${(period / drift).toFixed(0)}s`, "--drift-delay": `${-delay}s`, opacity: 1 - haze } as Vars}
          >
            <div className="drift-track">
              {[0, 1].flatMap((copy) =>
                clouds.map((c, i) => {
                  const aspect = ASPECT[c.sprite] ?? 3;
                  return (
                    <span
                      key={`${copy}-${i}`}
                      className="drift-cloud"
                      style={{
                        left: frame(c.x + period / 2 + copy * period - (c.h * aspect) / 2),
                        top: frame(middle - c.y - c.h / 2),
                        width: frame(c.h * aspect),
                        height: frame(c.h),
                        backgroundImage: `url("/sprites/clouds/${c.sprite}.webp")`,
                        scale: c.flip ? "-1 1" : undefined,
                      }}
                    />
                  );
                }),
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
