// The travel papers that spill out of the suitcase (Papers.tsx): where each
// one rests, which one is picked, and their motion. The canvas (StoryCanvas.tsx)
// calls drivePapers every frame with the eased story; it writes CSS variables
// straight onto the papers' elements, so nothing re-renders while they move.
import { useSyncExternalStore } from "react";
import { SPILL, WIND, unit } from "./story";

export type PaperKind = "sticker" | "stamp" | "postcard" | "tag";

export type Paper = {
  /** Airport code (data/airports.ts) */
  code: string;
  kind: PaperKind;
  /** Where it rests: its centre, as a share of the open case's width and
   * height on the screen (from its top left) */
  x: number;
  y: number;
  /** Its tilt at rest (degrees) */
  tilt: number;
  /** Its width, as a share of the open case's width */
  w: number;
  /** Its painted art's size in px, once it is in (public/art/papers/<code>.webp,
   * made by tools/papers.py); without it the paper is drawn in CSS */
  art?: [number, number];
};

// Laid out on the open case (wide windows lay it on its side: the base on the
// left, the lid on the right), with real gaps; one has slid half off the
// lid's far edge and the tag has fallen out to the left
export const PAPERS: Paper[] = [
  { code: "CDG", kind: "sticker", x: 0.24, y: 0.27, tilt: -8, w: 0.21, art: [623, 800] },
  { code: "FCO", kind: "stamp", x: 0.47, y: 0.42, tilt: 6, w: 0.16, art: [589, 800] },
  { code: "HND", kind: "stamp", x: 0.66, y: 0.24, tilt: -4, w: 0.16, art: [588, 800] },
  { code: "JFK", kind: "sticker", x: 0.93, y: 0.42, tilt: 9, w: 0.21, art: [710, 800] },
  { code: "IST", kind: "postcard", x: 0.27, y: 0.7, tilt: 4, w: 0.28, art: [800, 517] },
  { code: "DXB", kind: "postcard", x: 0.72, y: 0.68, tilt: -7, w: 0.28, art: [800, 520] },
  { code: "CAI", kind: "tag", x: 0.03, y: 0.52, tilt: 12, w: 0.13, art: [299, 800] },
];

/** Where the suitcase bursts open, in px from the window's top left; written by
 * the canvas every frame (HeroShot.tsx) */
export const burst = { x: 0, y: 0 };
/** Where the open case lies on the screen: its middle, width and height, as
 * shares of the window; written by the canvas the same way */
export const table = { x: 0.5, y: 0.55, w: 0.52, h: 0.66 };

/* ------------------------------------------------------------ the picked one */

let picked: string | null = null;
const listeners = new Set<() => void>();
export function pick(code: string | null) {
  if (code === picked) return;
  picked = code;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const usePicked = () =>
  useSyncExternalStore(
    subscribe,
    () => picked,
    () => null,
  );

/* ----------------------------------------------------------------- motion */

const els: (HTMLElement | null)[] = [];
/** Papers.tsx hands each paper's outer element here (by its index in PAPERS) */
export const holdPaper = (i: number, el: HTMLElement | null) => {
  els[i] = el;
};

// Each paper leaves the case a little after the last one, and takes this share
// of the story to come down; the wind takes them one after another the same way
const STAGGER = 0.007;
const SPILL_LEN = SPILL[1] - SPILL[0] - STAGGER * (PAPERS.length - 1);
const WIND_LEN = WIND[1] - WIND[0] - 0.008 * (PAPERS.length - 1);
// How high a paper first pops out of the case (px at a 1000 px window), how
// far it swings side to side on the way down, and how many swings
const POP = 260;
const SWING = 70;
const SWINGS = 2.5;
// Spin on the way down (degrees), and the sway at rest
const SPIN = [220, -300, 260, -200, 320, -240, 180];
const SWAY = 1.6;

const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** Lays the papers out for the story at `b` (the eased second move), `s`
 * seconds in. `calm`: reduced motion, they only fade in where they rest */
export function drivePapers(b: number, s: number, calm: boolean) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const u = H / 1000;
  PAPERS.forEach((paper, i) => {
    const el = els[i];
    if (!el) return;
    // Where it rests, and how wide it is, on the case as it lies in this window
    const restX = (table.x + (paper.x - 0.5) * table.w) * W;
    const restY = (table.y + (paper.y - 0.5) * table.h) * H;
    el.style.setProperty("--x", `${restX.toFixed(1)}px`);
    el.style.setProperty("--y", `${restY.toFixed(1)}px`);
    el.style.setProperty("--w", `${(paper.w * table.w * W).toFixed(1)}px`);
    const k = unit((b - SPILL[0] - i * STAGGER) / SPILL_LEN);
    const w = unit((b - WIND[0] - i * 0.008) / WIND_LEN);
    let dx = 0;
    let dy = 0;
    let r = 0;
    let scale = 1;
    let o = 1;
    if (calm) {
      o = unit((b - SPILL[0]) / (SPILL[1] - SPILL[0])) * (1 - unit((b - WIND[0]) / (WIND[1] - WIND[0])));
    } else {
      // Out of the case: from the burst to its place, popping up first and
      // swinging side to side like a leaf, spinning less and less
      const fromX = burst.x - restX;
      const fromY = burst.y - restY;
      const e = easeOut(k);
      const swing = (1 - k) * SWING * u * Math.sin(k * SWINGS * Math.PI * 2 + i * 1.7);
      dx = fromX * (1 - e) + swing;
      dy = fromY * (1 - e) - POP * u * Math.sin(Math.PI * Math.min(1, k * 1.4)) * (1 - k);
      r = SPIN[i % SPIN.length] * (1 - e) + swing * 0.15;
      scale = 0.25 + 0.75 * easeOut(Math.min(1, k * 1.6));
      o = k > 0 ? 1 : 0;
      // At rest, a gentle sway
      r += SWAY * Math.sin(s * 0.9 + i * 2.1) * k;
      dy += 3 * u * Math.sin(s * 1.3 + i) * k;
      // The wind: off up and to the right, turning over
      const g = w * w;
      dx += g * (W * 0.9 + i * 30);
      dy -= g * H * (0.35 + 0.05 * (i % 3)) - Math.sin(w * Math.PI) * 60 * u;
      r += g * (140 + i * 20);
      o *= 1 - unit((w - 0.7) / 0.3);
    }
    el.style.setProperty("--dx", `${dx.toFixed(1)}px`);
    el.style.setProperty("--dy", `${dy.toFixed(1)}px`);
    el.style.setProperty("--r", `${r.toFixed(2)}deg`);
    el.style.setProperty("--s", scale.toFixed(3));
    el.style.opacity = o.toFixed(3);
  });
}
