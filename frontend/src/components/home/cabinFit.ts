// Where the camera brings the plane when it goes in on it to choose a cabin,
// and the sums between the window's px and the plane's metres. No three.js here:
// the page uses this before the 3D scene has loaded.
import { CABIN_ZONES, CX, type CabinId } from "@/components/scene/cabinShape";

export type CabinRest = {
  /** The window */
  w: number;
  h: number;
  /** Where `middle` on the plane sits (px from the window's corner) */
  x: number;
  y: number;
  /** px per metre */
  scale: number;
  /** The way the nose points (radians, 0 is right, clockwise) */
  heading: number;
  /** The point on the plane's length (model metres) that is held at x, y */
  middle: number;
  /** Which side of the plane the class names go on (model z) */
  side: number;
};

// From the hole's middle to the nose's tip and to the hole's far end (metres)
const TO_NOSE = 14.95;
const TO_END = 10.05;
const MIDDLE = 0.35;
// Half the width to keep clear: the fuselage and the class names beside it (metres)
const HALF_WIDE = 3.7;
// Half the fuselage and a bit: where the class names sit (metres)
const LABEL_OFF = 2.95;

/**
 * The camera goes in on the plane as it flies, so it keeps its heading, as large as
 * that fits in what the window has free. `panel`: the search ticket, when it stays
 * on screen beside the plane. Without it the window is narrow, and a plane lying
 * across it would be too small to read: that one comes round to run up or down.
 */
export function restFor(w: number, h: number, panel: DOMRect | null, heading: number, labelSide?: number): CabinRest {
  const [left, right, top, bottom] = panel ? [28, panel.left - 20, 84, h - 28] : [14, w - 14, 76, h - 84];
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  const long = TO_NOSE + TO_END;
  const scale = Math.min((right - left) / (long * Math.abs(c) + 2 * HALF_WIDE * Math.abs(s)), (bottom - top) / (long * Math.abs(s) + 2 * HALF_WIDE * Math.abs(c)), h / 14);
  const off = (scale * (TO_NOSE - TO_END)) / 2;
  // The names go on the plane's upper side, or its left when it runs up or down the window
  const side = labelSide ?? (Math.abs(c) > 0.35 ? Math.sign(c) : -Math.sign(s));
  return { w, h, scale, heading, middle: MIDDLE, x: (left + right) / 2 - off * c, y: (top + bottom) / 2 - off * s, side };
}

/** A point on the plane's floor (model metres) on the screen */
export function toScreen(rest: CabinRest, mx: number, mz: number) {
  const { x, y, scale, heading, middle } = rest;
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  const m = mx - middle;
  return { x: x + scale * (-m * c + mz * s), y: y + scale * (-m * s - mz * c) };
}

/** The class and fuselage at a point in aircraft-local metres. */
export function cabinAt(x: number, z: number): { cabin: CabinId | null; onBody: boolean } {
  const along = x + CX;
  const onBody = Math.abs(z) < 2.15 && along > 0.5 && along < 32;
  if (Math.abs(z) > 1.85) return { cabin: null, onBody };
  return { cabin: CABIN_ZONES.find((c) => along >= c.from && along <= c.to)?.id ?? null, onBody };
}

/** Where a class's name goes */
export function labelAt(rest: CabinRest, zone: { from: number; to: number }) {
  return toScreen(rest, (zone.from + zone.to) / 2 - CX, rest.side * LABEL_OFF);
}
