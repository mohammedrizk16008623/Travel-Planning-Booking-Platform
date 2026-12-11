import type { CabinId } from "@/components/scene/cabinShape";

import type { CabinClass, PassengerType } from "../types";

/** GET /api/flight-bookings/:id/seats?leg=outbound|return (FLT-28) */
export interface SeatMap {
  bookingId: string;
  leg: Leg;
  flightNumber: string;
  cabinClass: CabinClass;
  departureTime: string;
  canSelect: boolean;
  reason: string | null;
  seatLetters: string;
  seatsFree: number;
  rows: { row: number; seats: { seat: string; status: "free" | "taken" | "mine"; passengerIndex: number | null }[] }[];
  passengers: { passengerIndex: number; name: string; type: PassengerType; seat: string | null }[];
}

export type Leg = "outbound" | "return";

/** How one seat is drawn */
export type SeatShow = "free" | "hover" | "taken" | "picked" | "current";

/** Where the 3D scene is, or is going */
export type Scene = "cabin" | "seats" | "away";

/**
 * What the page and the 3D scene say to each other. The scene reads it every
 * frame and calls back through it, so React never re-renders the canvas.
 */
export type JourneyLink = {
  scene: Scene;
  /** 1 flying out (nose right), -1 coming back */
  facing: 1 | -1;
  // The cabin step
  chosen: CabinId;
  hover: CabinId | null;
  offered: CabinId[];
  labels: Partial<Record<CabinId, HTMLElement | null>>;
  onPick: (id: CabinId) => void;
  onHover: (id: CabinId | null) => void;
  // The seat step
  map: SeatMap | null;
  /** How each seat looks now */
  seatShow: (seat: string) => SeatShow;
  /** Bumped when seatShow would answer differently */
  shows: number;
  /** The seat to keep in view, if any */
  focus: string | null;
  onSeat: (seat: string) => void;
  onSeatHover: (seat: string | null) => void;
  /** Row numbers over the aisle, placed every frame */
  rowEls: Map<number, HTMLElement>;
  /** Pixels on the right covered by the page's panel */
  inset: number;
  /** The scene's word that it arrived */
  onArrived: (scene: Scene) => void;
  /** The terminal's window, once its wall is up: the sky shrinks into it */
  windowEl: HTMLElement | null;
  /** The plane has flown on out of the terminal's window */
  onFlown: () => void;
};
