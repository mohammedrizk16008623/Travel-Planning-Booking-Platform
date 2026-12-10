// Where the map's plane is, written by the map (WorldMap.tsx) every frame and
// read by the 3D plane drawn over it (MapPlane.tsx)
import { useSyncExternalStore } from "react";
import type { CabinId } from "@/components/scene/cabinShape";
import type { cabinAt, CabinRest } from "./cabinFit";
import { unit } from "./story";

export const MAP_AIRLINER = { length: 34, middle: 2.4, look: 62 * Math.PI / 180, outlinePx: 1.5 };
const CABIN_OPEN_SECONDS = 0.68;
const CABIN_CLOSE_SECONDS = 0.46;

export type MapPlaneFrame = {
  dt: number;
  seconds: number;
  width: number;
  height: number;
  dpr: number;
  still: boolean;
};

export const mapPlane = {
  /** Its middle, in px from the map's top-left corner, as if the camera had not gone in */
  x: 0,
  y: 0,
  /** The way it points on the screen (radians, 0 is right, clockwise) */
  heading: 0,
  bob: 0,
  /** Nose to tail (px) */
  length: 0,
  /** 0 hidden to 1 shown */
  alpha: 0,
  /** 1 high over the map, coming in, to 0 down at map height */
  high: 0,
  /** The enlarged aircraft's position and length, for its shadow */
  lift: { x: 0, y: 0, length: 0, heading: 0 },
  box: null as HTMLDivElement | null,
  /** Target used by the shared WebGPU renderer */
  canvas: null as HTMLCanvasElement | null,
  /** Returns false until the render surface is available */
  draw: null as ((frame: MapPlaneFrame) => boolean) | null,
};

export const cabinMotion = {
  progress: 0,
  amount: 0,
  rest: null as CabinRest | null,
  hover: null as CabinId | null,
  pick: null as ((x: number, y: number) => ReturnType<typeof cabinAt> | null) | null,
  updateLabels: null as ((amount: number, dt: number) => void) | null,
};

export function moveCabin(open: boolean, dt: number, still: boolean) {
  const step = still ? 1 : dt / (open ? CABIN_OPEN_SECONDS : CABIN_CLOSE_SECONDS);
  const t = unit(cabinMotion.progress + (open ? step : -step));
  cabinMotion.progress = t;
  cabinMotion.amount = t * t * (3 - 2 * t);
  return cabinMotion.amount;
}

// Who draws the 3D plane: the story's canvas, which already has the renderer,
// the GPU device and the model (WebGPU can draw to more than one canvas), or,
// where it can't (the WebGL2 fallback), the plane's own canvas.
// "waiting" until the story's renderer has started
type Host = "waiting" | "story" | "own";
let host: Host = "waiting";
const heard = new Set<() => void>();

export function setPlaneHost(next: Host) {
  if (next === host) return;
  host = next;
  heard.forEach((tell) => tell());
}

export function usePlaneHost() {
  return useSyncExternalStore(
    (tell) => {
      heard.add(tell);
      return () => heard.delete(tell);
    },
    () => host,
    () => "waiting" as Host,
  );
}
