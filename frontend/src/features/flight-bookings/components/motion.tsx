"use client";

import "./motion.css";

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/**
 * A figure whose digits roll to their new value like an odometer. Keyed from
 * the right, so the units stay the same element as the figure grows. Screen
 * readers get the plain text.
 */
export function Rolling({ text, className = "" }: { text: string; className?: string }) {
  const chars = [...text];
  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden className="inline-flex items-start leading-none tabular-nums">
        {chars.map((c, i) => {
          const key = chars.length - i;
          if (!/\d/.test(c)) {
            return (
              <span key={`s${key}`} className="whitespace-pre">
                {c}
              </span>
            );
          }
          return (
            <span key={`d${key}`} className="relative inline-block h-[1em] w-[0.64em] overflow-hidden text-center">
              <span
                className="flex flex-col transition-transform duration-700 ease-[cubic-bezier(.2,.9,.2,1)] motion-reduce:transition-none"
                style={{ transform: `translateY(${-Number(c)}em)` }}
              >
                {DIGITS.map((d) => (
                  <span key={d} className="block h-[1em]">
                    {d}
                  </span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}

const CLOUDS = [
  { src: "far-02", w: "15rem", top: "8%", t: "110s", d: "-20s", o: 0.9 },
  { src: "far-05", w: "22rem", top: "58%", t: "140s", d: "-75s", o: 0.75 },
  { src: "far-07", w: "18rem", top: "30%", t: "125s", d: "-48s", o: 0.6 },
  { src: "far-03", w: "12rem", top: "78%", t: "95s", d: "-5s", o: 0.8 },
];

/** Clouds drifting right to left behind a sky window's content */
export function DriftingClouds() {
  return (
    <div aria-hidden className="absolute inset-0 -z-10 [container-type:inline-size]">
      {CLOUDS.map((c) => (
        // eslint-disable-next-line @next/next/no-img-element -- decorative sprites, already sized webp
        <img
          key={c.src}
          src={`/sprites/clouds/${c.src}.webp`}
          alt=""
          className="sky-cloud"
          style={{ top: c.top, ["--w" as string]: c.w, ["--t" as string]: c.t, ["--d" as string]: c.d, ["--o" as string]: c.o }}
        />
      ))}
    </div>
  );
}
