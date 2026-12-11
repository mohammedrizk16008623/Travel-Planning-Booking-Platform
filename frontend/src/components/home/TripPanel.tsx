"use client";

// The search panel docked beside the map in the home page's second section,
// drawn as a boarding pass: a stub with the title, torn from
// the body along a perforation with a notch punched at each end, a row of
// punched holes, and a magenta sheet showing behind it (.ticket in
// globals.css). It lies a little askew and straightens when used.
//
// Two tabs, FLIGHT and HOTEL. A click on the map (WorldMap.tsx) fills in the
// field that is waiting for a place (trip.ts); typing in a field moves the
// map the other way. Both forms are plain GET forms to the search pages, so
// they work before any script has loaded.
import { useId, useState, type ReactNode } from "react";
import { airportLabel, findAirport, type Airport } from "@/data/airports";
import { Choice, DateField, PartyField, type PartyRow } from "./fields";
import { CABIN_VIEW, setTrip, useTrip, type Tab } from "./trip";

const LABEL = "text-[0.66rem] font-bold uppercase tracking-[0.16em] text-navy/55";
const INPUT =
  "w-full min-w-0 bg-transparent font-display text-[0.95rem] font-semibold text-navy outline-none placeholder:text-navy/35 sm:text-base";
const CELL = "flex min-w-0 items-center gap-2.5 px-3 py-1.5 transition-colors focus-within:bg-cream sm:px-3.5 sm:py-2";
// A field in a box of its own
const BOX = "rounded-[0.7rem] border-[1.5px] border-navy/30 focus-within:border-navy";

const count = (to: number, one: string, many: string) => Array.from({ length: to }, (_, i) => [i + 1, `${i + 1} ${i ? many : one}`] as const);
// Who is flying, as the flight search takes it (adults, children, infants).
// At most nine seats on one booking; infants sit on an adult's lap, one each.
const FLYERS: readonly PartyRow[] = [
  { key: "adults", label: "Adults", hint: "12 and over", one: "adult", many: "adults", min: 1, max: (p) => 9 - (p.children ?? 0) },
  { key: "children", label: "Children", hint: "2 to 11", one: "child", many: "children", min: 0, max: (p) => 9 - (p.adults ?? 1) },
  { key: "infants", label: "Infants", hint: "Under 2, on a lap", one: "infant", many: "infants", min: 0, max: (p) => p.adults ?? 1 },
];
// Who is staying; the hotel search takes the total as "guests"
const STAYERS: readonly PartyRow[] = [
  { key: "adults", label: "Adults", hint: "18 and over", one: "adult", many: "adults", min: 1, max: (p) => 8 - (p.children ?? 0) },
  { key: "children", label: "Children", hint: "Under 18", one: "child", many: "children", min: 0, max: (p) => 8 - (p.adults ?? 1) },
];
// The day after a YYYY-MM-DD date
const dayAfter = (v: string) => {
  const d = new Date(`${v}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const ROOMS = count(4, "room", "rooms");
const CABINS = [
  ["economy", "Economy"],
  ["premium_economy", "Premium economy"],
  ["business", "Business"],
  ["first", "First"],
] as const;

/** The panel's id, and the id of the place in its paper where the city view puts its list (CityView.tsx) */
export const TRIP_PANEL = "trip-panel";
export const STAYS_SLOT = "trip-panel-stays";

export default function TripPanel({ airports, docked }: { airports: Airport[]; docked: boolean }) {
  const trip = useTrip();
  const tabs = useId();
  const tab = (id: Tab, label: string, icon: ReactNode) => (
    <button
      type="button"
      role="tab"
      id={`${tabs}-${id}`}
      aria-selected={trip.tab === id}
      aria-controls={`${tabs}-panel`}
      // A tab also steps back out of the city view and the cabin view
      onClick={() => setTrip({ tab: id, search: null, cabinOpen: false })}
      className={`-skew-x-[14deg] border-[1.5px] border-navy px-5 py-1.5 font-display text-sm font-extrabold uppercase italic tracking-wide transition-colors sm:px-6 sm:py-2 ${
        trip.tab === id ? "bg-magenta text-cream" : "bg-cream-light text-navy hover:bg-cream"
      }`}
    >
      <span className="flex skew-x-[14deg] items-center gap-2">
        {icon}
        {label}
      </span>
    </button>
  );

  return (
    <div
      id={TRIP_PANEL}
      inert={!docked}
      data-cabin={trip.cabinOpen || undefined}
      className="trip-panel pointer-events-auto absolute z-[5] inset-x-3 bottom-3 [@media(min-aspect-ratio:5/4)]:inset-x-auto [@media(min-aspect-ratio:5/4)]:bottom-auto [@media(min-aspect-ratio:5/4)]:right-[5vw] [@media(min-aspect-ratio:5/4)]:top-1/2 [@media(min-aspect-ratio:5/4)]:w-[min(29rem,40vw)]"
      style={{ opacity: "var(--dock)", translate: "var(--dock-x) var(--dock-y)" }}
    >
      <div className="ticket-tilt">
      <div role="tablist" aria-label="What to search for" className="relative z-10 -mb-[1.5px] ml-4 flex gap-1.5">
        {tab("flight", "Flight", <PlaneIcon />)}
        {tab("hotel", "Hotel", <BedIcon />)}
      </div>
      <div id={`${tabs}-panel`} role="tabpanel" aria-labelledby={`${tabs}-${trip.tab}`} className="ticket">
        {/* While a city is open its list takes the form's place on the same paper */}
        <div id={STAYS_SLOT} hidden={!trip.stays} />
        <div hidden={trip.stays}>
        <div className="ticket-stub relative px-4 pb-3 pt-3 sm:px-6 sm:pb-4 sm:pt-5">
          {/* The section's title, small, as the line printed along the top of a boarding pass */}
          <p className="mb-1.5 flex items-center gap-2 font-display text-[0.6rem] font-bold uppercase tracking-[0.18em] text-magenta sm:mb-2 sm:text-[0.66rem]">
            <span aria-hidden className="italic">01</span>
            <span aria-hidden className="h-px w-6 bg-magenta" />
            Plan your next journey
          </p>
          <h2 className="font-display text-[1.35rem] font-extrabold italic leading-none tracking-[-0.03em] text-navy sm:text-[1.9rem]">
            {trip.tab === "flight" ? "Where to?" : "Where to stay?"}
          </h2>
          <p className="mt-1 text-[0.8rem] font-medium text-navy/65 sm:mt-1.5 sm:text-sm">
            {trip.tab === "hotel" ? "Pick a city on the map, or type one." : trip.cabinOpen ? "Choose a cabin on the aircraft or from the list." : trip.field === "from" ? "Pick your departure airport on the map, or type a city." : "Pick your destination on the map, or type a city."}
          </p>
          {/* A pen stroke under the line */}
          <svg aria-hidden viewBox="0 0 120 8" preserveAspectRatio="none" className="mt-1 hidden h-1.5 w-28 text-magenta sm:block">
            <path d="M2 5.5C22 2.5 40 2 62 3.2S100 5 118 2.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </div>
        <div className="ticket-body relative px-4 pb-6 pt-3 sm:px-6 sm:pb-7 sm:pt-4">
        {trip.tab === "flight" ? <FlightForm airports={airports} /> : <HotelForm airports={airports} />}
        {trip.tab === "flight" && trip.to && (
          // A coupon of its own, so it is not missed: a dashed magenta edge, a
          // pink wash and a filled button; it pops in for each new destination
          <div
            key={trip.to.code}
            className="ticket-extra mt-3 hidden items-center gap-3 rounded-[0.7rem] border-[1.5px] border-dashed border-magenta bg-magenta/10 p-2.5 pr-3 sm:mt-4 [@media(min-aspect-ratio:5/4)_and_(min-height:680px)]:flex"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- a small decoration, served as is */}
            <img aria-hidden alt="" src="/art/spot-suitcase.webp" className="-my-2 h-14 w-auto shrink-0 -rotate-6 select-none" />
            <p className="min-w-0 flex-1 text-[0.8rem] leading-snug text-navy/75">
              <span className="block font-display text-[0.6rem] font-bold uppercase tracking-[0.16em] text-magenta">Staying over?</span>
              <b className="block truncate font-display text-lg font-extrabold italic leading-tight tracking-[-0.02em] text-navy">Explore {trip.to.city}</b>
            </p>
            <button
              type="button"
              onClick={() => setTrip({ tab: "hotel", stay: trip.to })}
              className="shrink-0 -skew-x-[12deg] border-[1.5px] border-navy bg-magenta px-3 py-2 font-display text-xs font-extrabold uppercase italic tracking-wide text-cream shadow-[3px_3px_0_var(--color-navy)] transition-transform hover:-translate-y-0.5"
            >
              <span className="block skew-x-[12deg]">Find hotels →</span>
            </button>
          </div>
        )}
        </div>
        </div>
      </div>
      </div>
    </div>
  );
}

function FlightForm({ airports }: { airports: Airport[] }) {
  const trip = useTrip();
  // The return can't come before the departure; moving the departure past it clears it
  const [depart, setDepart] = useState("");
  const [back, setBack] = useState("");
  return (
    <form action="/flights" method="get" aria-label="Search flights">
      <div className="grid grid-cols-2 gap-1.5 sm:gap-2.5">
        {/* From and to: one box, torn down the middle */}
        <div className={`relative col-span-2 grid grid-cols-2 ${BOX} [&>label:first-of-type]:rounded-l-[0.6rem] [&>label:last-of-type]:rounded-r-[0.6rem] [&>label:last-of-type]:border-l-[1.5px] [&>label:last-of-type]:border-dashed [&>label:last-of-type]:border-navy/40`}>
        <button
          type="button"
          aria-label="Swap from and to"
          disabled={!trip.from || !trip.to}
          onClick={() => setTrip({ from: trip.to, to: trip.from })}
          className="absolute left-1/2 top-1/2 z-10 grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-[1.5px] border-magenta bg-cream-light text-magenta transition-colors hover:bg-magenta hover:text-cream disabled:opacity-40"
        >
          <svg aria-hidden viewBox="0 0 20 20" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 7h12l-3-3M16 13H4l3 3" />
          </svg>
        </button>
        <AirportField
          airports={airports}
          label="From"
          name="from"
          value={trip.from}
          waiting={trip.field === "from"}
          onFocus={() => setTrip({ field: "from" })}
          onPick={(a) => setTrip({ from: a, to: a && a === trip.to ? null : trip.to, field: a ? "to" : "from" })}
        />
        <AirportField
          airports={airports}
          label="To"
          name="to"
          className="!pl-6"
          placeholder="Anywhere"
          value={trip.to}
          waiting={trip.field === "to"}
          onFocus={() => setTrip({ field: "to" })}
          onPick={(a) => setTrip({ to: a && a === trip.from ? null : a })}
        />
        </div>
        <Cell label="Depart" icon={<CalendarIcon />}>
          <DateField
            label="Depart"
            name="depart"
            required
            value={depart}
            onChange={(v) => {
              setDepart(v);
              if (back && v > back) setBack("");
            }}
            className={INPUT}
          />
        </Cell>
        <Cell label="Return" icon={<CalendarIcon />}>
          <DateField label="Return" name="return" placeholder="One way" value={back} onChange={setBack} min={depart || undefined} className={INPUT} />
        </Cell>
        <Cell label="Travellers" icon={<PersonIcon />}>
          <PartyField label="Travellers" rows={FLYERS} unit={["traveller", "travellers"]} defaultValue={{ adults: 1 }} note="Up to 9 seats per booking. Each infant travels on an adult's lap." className={INPUT} />
        </Cell>
        <Cell label="Cabin" icon={<SeatIcon />}>
          <Choice
            label="Cabin"
            name="cabin"
            value={trip.cabin}
            onChange={(cabin) => setTrip({ cabin })}
            expanded={trip.cabinOpen}
            onExpandedChange={(cabinOpen) => setTrip({ cabinOpen })}
            relatedViewId={CABIN_VIEW}
            options={CABINS}
            className={INPUT}
          />
        </Cell>
      </div>
      <Submit>Search flights</Submit>
    </form>
  );
}

function HotelForm({ airports }: { airports: Airport[] }) {
  const trip = useTrip();
  // Check-out is at least a night after check-in
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  return (
    <form
      action="/hotels"
      method="get"
      aria-label="Search hotels"
      onSubmit={(e) => {
        // Opens the city view over the map (CityView.tsx), not another page
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const city = trip.stay ?? findAirport(String(form.get("city") ?? ""), airports);
        if (!city) return;
        setTrip({
          stay: city,
          search: { city, checkIn: String(form.get("checkIn") ?? ""), checkOut: String(form.get("checkOut") ?? ""), guests: Number(form.get("guests")), rooms: Number(form.get("rooms")) },
        });
      }}
    >
      <div className="grid grid-cols-2 gap-1.5 sm:gap-2.5">
        <div className={`col-span-2 ${BOX} [&>label]:rounded-[0.6rem]`}>
          <AirportField airports={airports} label="Destination" name="city" by="city" placeholder="Any city" value={trip.stay} waiting onPick={(a) => setTrip({ stay: a })} />
        </div>
        <Cell label="Check in" icon={<CalendarIcon />}>
          <DateField
            label="Check in"
            name="checkIn"
            value={checkIn}
            onChange={(v) => {
              setCheckIn(v);
              if (checkOut && v && checkOut <= v) setCheckOut("");
            }}
            className={INPUT}
          />
        </Cell>
        <Cell label="Check out" icon={<CalendarIcon />}>
          <DateField label="Check out" name="checkOut" value={checkOut} onChange={setCheckOut} min={checkIn ? dayAfter(checkIn) : undefined} className={INPUT} />
        </Cell>
        <Cell label="Guests" icon={<PersonIcon />}>
          <PartyField label="Guests" rows={STAYERS} unit={["guest", "guests"]} defaultValue={{ adults: 2 }} totalName="guests" className={INPUT} />
        </Cell>
        <Cell label="Rooms" icon={<BedIcon />}>
          <Choice label="Rooms" name="rooms" defaultValue={1} options={ROOMS} className={INPUT} />
        </Cell>
      </div>
      <Submit>Search stays</Submit>
    </form>
  );
}

function Cell({ label, icon, children }: { label: string; icon: ReactNode; children: ReactNode }) {
  return (
    <label className={`${CELL} ${BOX}`}>
      <span className="hidden shrink-0 text-navy sm:block">{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={LABEL}>{label}</span>
        {children}
      </span>
    </label>
  );
}

function Submit({ children }: { children: ReactNode }) {
  return (
    <button
      type="submit"
      className="ticket-go group mx-auto mt-3 flex w-[94%] -skew-x-[14deg] items-center justify-center bg-magenta px-6 py-2.5 font-display text-[0.95rem] font-extrabold uppercase italic tracking-wide text-cream transition-colors hover:bg-magenta-deep sm:mt-4 sm:py-3"
    >
      <span className="flex skew-x-[14deg] items-center gap-2">
        {children}
        <svg aria-hidden viewBox="0 0 20 12" className="h-[0.8em] w-[1.35em] transition-transform group-hover:translate-x-1" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M0 6h17M12 1l5 5-5 5" />
        </svg>
      </span>
    </button>
  );
}

// A place typed or picked: shows "City (CODE)", submits the code (or the city)
function AirportField({
  airports,
  label,
  name,
  by = "code",
  className = "",
  placeholder,
  value,
  waiting,
  onFocus,
  onPick,
}: {
  airports: Airport[];
  label: string;
  name: string;
  by?: "code" | "city";
  className?: string;
  placeholder?: string;
  value: Airport | null;
  /** The next click on the map lands here */
  waiting?: boolean;
  onFocus?: () => void;
  onPick: (airport: Airport | null) => void;
}) {
  const list = useId();
  const [text, setText] = useState(value ? airportLabel(value) : "");
  // Follow the map: when the choice changes from outside, show it
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value ? airportLabel(value) : "");
  }
  return (
    <label className={`${CELL} relative !items-stretch flex-col !gap-0.5 ${className}`}>
      <span className={LABEL}>
        {label}
        {waiting && <span aria-hidden className="ml-1.5 inline-block size-1.5 rounded-full bg-magenta align-middle" />}
      </span>
      <input
        value={text}
        placeholder={placeholder}
        autoComplete="off"
        list={list}
        className={INPUT}
        onFocus={onFocus}
        onChange={(e) => {
          const typed = e.target.value;
          setText(typed);
          // A whole label (a suggestion was taken) counts at once
          const exact = airports.find((a) => airportLabel(a).toLowerCase() === typed.trim().toLowerCase());
          if (exact) onPick(exact);
        }}
        onBlur={() => {
          const found = findAirport(text, airports);
          if (found) {
            setText(airportLabel(found));
            onPick(found);
          } else {
            setText("");
            onPick(null);
          }
        }}
      />
      <input type="hidden" name={name} value={value ? (by === "code" ? value.code : value.city) : ""} />
      <datalist id={list}>
        {airports.map((a) => (
          <option key={a.code} value={airportLabel(a)}>
            {a.name}, {a.country}
          </option>
        ))}
      </datalist>
    </label>
  );
}

function CalendarIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-[1.15rem]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  );
}

function PersonIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-[1.15rem]" fill="currentColor">
      <circle cx="12" cy="7.5" r="4" />
      <path d="M4 21c0-4.4 3.6-7.5 8-7.500s8 3.1 8 7.500z" />
    </svg>
  );
}

function SeatIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-[1.15rem]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 3.500v9.500a3 3 0 003 3h7.500M10 12h6.500a2 2 0 012 2v2M9 20.500h9.5" />
    </svg>
  );
}

function PlaneIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="currentColor">
      <path d="M22.5 12c0-1-1.2-1.7-2.6-1.7h-4.6L10.2 3H7.9l2.6 7.3H6.2L4.4 8H2.6l1.2 4-1.2 4h1.8l1.8-2.3h4.3L7.9 21h2.3l5.1-7.3h4.6c1.4 0 2.6-.7 2.6-1.7z" />
    </svg>
  );
}

function BedIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 18V6M3 14h18v4M21 14v-2.5A3.5 3.5 0 0017.5 8H11v6" />
      <circle cx="7" cy="10.5" r="1.8" />
    </svg>
  );
}
