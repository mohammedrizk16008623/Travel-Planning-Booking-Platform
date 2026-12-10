// What the visitor has picked in the home page's second section, shared
// between the search panel (TripPanel.tsx) and the map (WorldMap.tsx, a canvas
// that reads it every frame).
//
// The panel subscribes with useTrip(); the map calls getTrip() in its frame
// loop and compares references, so a change never re-renders the canvas.
import { useSyncExternalStore } from "react";
import { airportByCode, type Airport } from "@/data/airports";
import type { CabinId } from "@/components/scene/cabinShape";

export type Tab = "flight" | "hotel";
export type Field = "from" | "to";
export const CABIN_VIEW = "cabin-view";

export type Trip = {
  tab: Tab;
  /** Flight: where from and where to */
  from: Airport | null;
  to: Airport | null;
  /** Flight: which of the two the next click on the map fills in */
  field: Field;
  /** Hotel: where to stay (an airport's city, until the cities data is in) */
  stay: Airport | null;
  /** The airport under the pointer on the map */
  hover: Airport | null;
  /** Hotel: the search sent, which opens the city view (CityView.tsx) until
   * it is closed */
  search: StaySearchSent | null;
  /** The city covers the world map beneath it. */
  cityOpen: boolean;
  /** The city view's list is on the ticket in the search form's place (from
   * when the clouds have closed on the way in to when they have on the way out) */
  stays: boolean;
  /** The city view wants the story's cloud deck closed over the map (StoryCanvas.tsx) */
  veil: boolean;
  /** Flight: the class of travel */
  cabin: CabinId;
  /** The map's camera is in on the plane, open from above, to choose the class on (CabinView.tsx) */
  cabinOpen: boolean;
};

/** Dates as yyyy-mm-dd, or "" to let the server pick */
export type StaySearchSent = { city: Airport; checkIn: string; checkOut: string; guests: number; rooms: number };

let trip: Trip = { tab: "flight", from: airportByCode("CAI"), to: null, field: "to", stay: null, hover: null, search: null, cityOpen: false, stays: false, veil: false, cabin: "economy", cabinOpen: false };
const listeners = new Set<() => void>();

export const getTrip = () => trip;

export function setTrip(change: Partial<Trip>) {
  const keys = Object.keys(change) as (keyof Trip)[];
  if (keys.every((k) => trip[k] === change[k])) return;
  trip = { ...trip, ...change };
  listeners.forEach((l) => l());
}

export const subscribeTrip = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Whether a city hotel search is active (changes only on open/close, unlike useTrip) */
export const useSearchOpen = () =>
  useSyncExternalStore(
    subscribeTrip,
    () => !!trip.search,
    () => false,
  );
/** Whether the city view is open over the world map (changes only with that, unlike useTrip) */
export const useCityOpen = () =>
  useSyncExternalStore(
    subscribeTrip,
    () => trip.cityOpen,
    () => false,
  );
/** Whether the city view wants the clouds closed (changes only with that) */
export const useVeil = () =>
  useSyncExternalStore(
    subscribeTrip,
    () => trip.veil,
    () => false,
  );
/** Whether the plane is open to choose a cabin on (changes only with that) */
export const useCabinOpen = () =>
  useSyncExternalStore(
    subscribeTrip,
    () => trip.cabinOpen,
    () => false,
  );
/** The class chosen (changes only with that) */
export const useCabin = () =>
  useSyncExternalStore(
    subscribeTrip,
    () => trip.cabin,
    () => "economy" as CabinId,
  );
export const useTrip = () => useSyncExternalStore(subscribeTrip, getTrip, getTrip);

/** A click on the map snapped to this airport */
export function choose(airport: Airport) {
  if (trip.tab === "hotel") return setTrip({ stay: airport });
  if (trip.field === "from") {
    // The same airport can't be both ends
    return setTrip({ from: airport, to: trip.to === airport ? null : trip.to, field: "to" });
  }
  // Picking the "from" airport as the "to" swaps the two ends when there is
  // a "to" to swap with; otherwise it is taken as wanting to change "from"
  if (airport === trip.from) return setTrip(trip.to ? { from: trip.to, to: airport } : { field: "from" });
  setTrip({ to: airport });
}
