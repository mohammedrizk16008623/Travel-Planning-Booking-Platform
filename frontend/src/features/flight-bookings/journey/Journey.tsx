"use client";

// The booking as one 3D journey (FLT-22, FLT-28, FLT-19, FLT-21, PAY-01, FLT-23).
//
// 1. The airliner flies with its roof off; pick a cabin on it (its name, or
//    anywhere over it), say who travels, and the ticket button holds the
//    seats (POST /api/flight-bookings/hold).
// 2. The camera dives into the cabin: the real seat map
//    (GET /api/flight-bookings/:id/seats) as a deck of 3D seats. Each seat
//    picked opens the passenger's card; a round trip then turns the plane
//    round for the return's seats. The airline's policies come last.
// 3. The details go to the backend (POST /api/flight-bookings), then the seats
//    (PATCH /api/flight-bookings/:id/seat, which needs the details first).
// 4. The plane flies off and the terminal's kiosk takes the card (JourneyKiosk).
//
// The URL carries ?booking=<id> once seats are held, so a reload picks up
// where it was. Phones and reduced motion get the classic pages instead.
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { CABIN_ZONES, type CabinId } from "@/components/scene/cabinShape";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";

import { HoldTimer } from "../components/HoldTimer";
import { RouteHeader, placeName } from "../components/RouteHeader";
import { Counter, StartBooking } from "../components/StartBooking";
import "../components/motion.css";
import { money, PASSENGER_LABEL, passengerTypes, plural, splitLocal, localDay } from "../format";
import type { CabinClass, FlightBookingDetail, FlightDetails, PassengerCounts } from "../types";
import { ui } from "../ui";
import "./journey.css";
import { JourneyKiosk } from "./JourneyKiosk";
import { RouteChart } from "./RouteChart";
import { SceneGuard } from "./SceneGuard";
import { draftProblems, emptyDraft, PassengerCard, PoliciesCard, type Draft } from "./PassengerCard";
import { checkoutUrl, submittedPayment } from "./paymentReturn";
import { passengerBody } from "../passengerRules";
import type { JourneyLink, Leg, Scene, SeatMap, SeatShow } from "./types";

const JourneyScene = dynamic(() => import("./JourneyScene"), { ssr: false });

const MAX_PASSENGERS = 9;
const INFANT_SHARE = 0.1;
const LEGS: Leg[] = ["outbound", "return"];
const ID_OF: Record<CabinClass, CabinId> = { Economy: "economy", "Premium Economy": "premium_economy", Business: "business", First: "first" };
const CLASS_OF = Object.fromEntries(Object.entries(ID_OF).map(([k, v]) => [v, k])) as Record<CabinId, CabinClass>;
/** Room on the right for the seat panel, in pixels */
const PANEL = 360;

type Step = "cabin" | "seats" | "kiosk";

// Tall enough too: a phone held sideways is wide but too short for the
// scenes and their panels, so it gets the classic pages like a phone
const WIDE = "(min-width: 768px) and (min-height: 540px)";
const CALM = "(prefers-reduced-motion: reduce)";
/** The 3D journey on a wide, tall screen; the classic pages on a phone (either way up) or with reduced motion */
function readMode(): "3d" | "classic" {
  return window.matchMedia(WIDE).matches && !window.matchMedia(CALM).matches ? "3d" : "classic";
}
function watchMode(changed: () => void) {
  const lists = [window.matchMedia(WIDE), window.matchMedia(CALM)];
  lists.forEach((l) => l.addEventListener("change", changed));
  return () => lists.forEach((l) => l.removeEventListener("change", changed));
}

/** "Window", "Aisle" or "Middle", from the seat's letter and the row's letters (aisle down the middle) */
function seatKind(seat: string, letters = ""): string {
  const k = letters.indexOf(seat.replace(/^\d+/, ""));
  if (k < 0) return "";
  if (k === 0 || k === letters.length - 1) return "Window";
  const half = Math.ceil(letters.length / 2);
  return k === half - 1 || k === half ? "Aisle" : "Middle";
}

function whenOf(leg: FlightDetails, end: "departure" | "arrival"): string {
  const { date, time } = splitLocal(end === "departure" ? leg.departureTimeLocal : leg.arrivalTimeLocal);
  return `${localDay(date)} · ${time}`;
}

export function Journey({
  legs,
  initialCabins,
  initialCounts,
  booking: resumed,
  paymentId,
}: {
  legs: FlightDetails[];
  initialCabins: (CabinClass | null)[];
  initialCounts: PassengerCounts;
  booking: FlightBookingDetail | null;
  paymentId: string | null;
}) {
  const router = useRouter();
  const mode = useSyncExternalStore(watchMode, readMode, () => null);

  // The classic pages: the cabin cards, or the booking's own next page
  useEffect(() => {
    if (mode !== "classic" || !resumed) return;
    // Back from paying (PAY-01): wait for that payment, not the review again
    const submitted = paymentId ?? submittedPayment(resumed.id);
    if (submitted) {
      router.replace(checkoutUrl(resumed.id, submitted, window.location.search));
      return;
    }
    router.replace(resumed.detailsSubmittedAt ? `/flight-bookings/${resumed.id}/review` : `/flight-bookings/${resumed.id}/passengers`);
  }, [mode, resumed, paymentId, router]);

  if (mode === null) return <div className="booking-stage grid place-items-center text-sm font-semibold text-navy/70">Getting the plane ready…</div>;
  if (mode === "classic")
    return resumed ? (
      <p className={`${ui.page} ${ui.muted}`}>Taking you to your booking…</p>
    ) : (
      <div className={`${ui.page} space-y-8`}>
        <RouteHeader
          from={{ code: legs[0].departureAirport.iata, place: placeName(legs[0].departureAirport.name), when: whenOf(legs[0], "departure") }}
          to={{ code: legs[0].arrivalAirport.iata, place: placeName(legs[0].arrivalAirport.name), when: whenOf(legs[0], "arrival") }}
        />
        <StartBooking legs={legs} initialCabins={initialCabins} initialCounts={initialCounts} />
      </div>
    );
  return <Journey3D legs={legs} initialCabins={initialCabins} initialCounts={initialCounts} resumed={resumed} paymentId={paymentId} />;
}

function Journey3D({
  legs,
  initialCabins,
  initialCounts,
  resumed,
  paymentId,
}: {
  legs: FlightDetails[];
  initialCabins: (CabinClass | null)[];
  initialCounts: PassengerCounts;
  resumed: FlightBookingDetail | null;
  paymentId: string | null;
}) {
  const [step, setStep] = useState<Step>(resumed ? (resumed.detailsSubmittedAt ? "kiosk" : "seats") : "cabin");
  const [booking, setBooking] = useState<FlightBookingDetail | null>(resumed);
  // The payment the kiosk waits on (back from the payment page), and whether
  // the kiosk is simply there (a reload) rather than flown down to
  const [payment, setPayment] = useState(paymentId);
  const [straightIn, setStraightIn] = useState(!!resumed?.detailsSubmittedAt);
  const [cabins, setCabins] = useState<(CabinClass | null)[]>(() =>
    resumed
      ? resumed.segments.map((s) => s.cabinClass)
      : legs.map((leg, i) => {
          const wanted = leg.cabins.find((c) => c.cabinClass === initialCabins[i] && c.availableSeats > 0);
          return wanted?.cabinClass ?? leg.cabins.find((c) => c.availableSeats > 0)?.cabinClass ?? null;
        }),
  );
  const [active, setActive] = useState(0);
  const [hover, setHover] = useState<CabinId | null>(null);
  const [counts, setCounts] = useState<PassengerCounts>(resumed?.passengerCounts ?? initialCounts);
  const [who, setWho] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [arrived, setArrived] = useState<Scene | null>(null);

  // Seats and passengers
  const types = useMemo(() => passengerTypes(counts), [counts]);
  const seated = useMemo(() => types.map((t, i) => (t === "infant" ? -1 : i)).filter((i) => i >= 0), [types]);
  const [maps, setMaps] = useState<(SeatMap | null)[]>([null, null]);
  const [seatLeg, setSeatLeg] = useState(0);
  const [picks, setPicks] = useState<(string | null)[][]>(() => legs.map(() => types.map(() => null)));
  const [cur, setCur] = useState(0);
  const [drafts, setDrafts] = useState<Draft[]>(() => types.map((t, i) => emptyDraft(t, resumed?.passengers[i])));
  const [card, setCard] = useState<number | null>(null);
  const [policies, setPolicies] = useState(false);
  const [seatHover, setSeatHover] = useState<string | null>(null);

  const leg = legs[active];
  const total = counts.adults + counts.children + counts.infants;
  const seats = counts.adults + counts.children;
  const currency = legs[0]?.currency ?? "EGP";
  const problemsFor = (list: (CabinClass | null)[]) =>
    [
      total > MAX_PASSENGERS && `At most ${MAX_PASSENGERS} people can travel on one booking.`,
      counts.infants > counts.adults && "Each infant travels on the lap of a different adult.",
      ...legs.map((l, i) => {
        const cabin = l.cabins.find((c) => c.cabinClass === list[i]);
        if (!cabin) return `Choose a cabin for flight ${l.flightNumber}.`;
        return cabin.availableSeats < seats && `Only ${plural(cabin.availableSeats, "seat")} left in ${cabin.cabinClass} on ${l.flightNumber}.`;
      }),
    ].filter((p): p is string => typeof p === "string");
  const travellerProblem = problemsFor(cabins).slice(0, 2).find((p) => !p.startsWith("Choose") && !p.startsWith("Only")) ?? null;
  const estimate = legs.reduce((sum, l, i) => {
    const price = l.cabins.find((c) => c.cabinClass === cabins[i])?.price ?? 0;
    return sum + price * seats + price * INFANT_SHARE * counts.infants;
  }, 0);

  // The page and the scene talk through one ref, so the canvas never re-renders
  const host = useRef<HTMLDivElement>(null);
  // How far the stage runs up under the navbar and the section links
  const stage = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => {
      el.style.setProperty("--journey-lift", "0px");
      const lift = el.getBoundingClientRect().top + window.scrollY;
      el.style.setProperty("--journey-lift", `${Math.max(0, Math.round(lift))}px`);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  const link = useRef<JourneyLink>({
    scene: step === "cabin" ? "cabin" : step === "seats" ? "seats" : "away",
    facing: 1,
    chosen: ID_OF[cabins[0] ?? "Economy"],
    hover: null,
    offered: [],
    labels: {},
    onPick: () => {},
    onHover: () => {},
    map: null,
    seatShow: () => "free",
    shows: 0,
    focus: null,
    onSeat: () => {},
    onSeatHover: () => {},
    rowEls: new Map(),
    inset: 0,
    onArrived: () => {},
    windowEl: null,
  });

  const map = maps[seatLeg];
  const legPicks = useMemo(() => picks[seatLeg] ?? [], [picks, seatLeg]);
  const taken = useMemo(() => {
    const set = new Set<string>();
    map?.rows.forEach((r) => r.seats.forEach((s) => s.status === "taken" && set.add(s.seat)));
    return set;
  }, [map]);
  const seatShow = useCallback(
    (seat: string): SeatShow => {
      if (taken.has(seat)) return "taken";
      const owner = legPicks.indexOf(seat);
      if (owner === cur) return "current";
      if (owner >= 0) return "picked";
      return seat === seatHover ? "hover" : "free";
    },
    [taken, legPicks, cur, seatHover],
  );

  const nextUnseated = (list: (string | null)[], after: number) => {
    const order = [...seated.filter((i) => i > after), ...seated.filter((i) => i <= after)];
    return order.find((i) => !list[i]) ?? null;
  };

  /** Seats done on this leg (or left to the airline): details first, then the return, then the policies */
  const legDone = (legIndex: number, all: Draft[] = drafts) => {
    const missing = (list: number[]) => list.find((i) => booking && draftProblems(all[i], booking).length > 0);
    if (legIndex === 0 && legs.length > 1) {
      const who = missing(seated);
      if (who !== undefined) setCard(who);
      else void openLeg(1);
      return;
    }
    const who = missing(types.map((_, i) => i));
    if (who !== undefined) setCard(who);
    else setPolicies(true);
  };

  const pickSeat = (seat: string) => {
    if (taken.has(seat) || card !== null || policies || busy) return;
    const owner = legPicks.indexOf(seat);
    if (owner >= 0 && owner !== cur) {
      setCur(owner);
      return;
    }
    const list = [...legPicks];
    list[cur] = seat;
    setPicks((all) => all.map((l, i) => (i === seatLeg ? list : l)));
    setError(null);
    if (seatLeg === 0) setCard(cur);
    else {
      const next = nextUnseated(list, cur);
      if (next === null) legDone(seatLeg);
      else setCur(next);
    }
  };

  const saveCard = (index: number, draft: Draft) => {
    const all = drafts.map((d, i) => (i === index ? draft : d));
    setDrafts(all);
    setCard(null);
    const next = nextUnseated(legPicks, index);
    if (next === null) legDone(seatLeg, all);
    else if (types[index] !== "infant") setCur(next);
  };

  async function loadMap(id: string, legIndex: number): Promise<SeatMap | null> {
    try {
      const m = await api<SeatMap>(`/flight-bookings/${id}/seats?leg=${LEGS[legIndex]}`);
      setMaps((all) => all.map((x, i) => (i === legIndex ? m : x)));
      // Seats this booking already has
      const mine = types.map((_, p) => m.rows.flatMap((r) => r.seats).find((s) => s.status === "mine" && s.passengerIndex === p)?.seat ?? null);
      if (mine.some(Boolean)) setPicks((all) => all.map((l, i) => (i === legIndex ? l.map((x, p) => x ?? mine[p]) : l)));
      return m;
    } catch (cause) {
      setError(`The seat map could not be loaded (${errorMessage(cause)}). You can let the airline choose the seats.`);
      return null;
    }
  }

  async function openLeg(legIndex: number) {
    if (!booking) return;
    setSeatLeg(legIndex);
    setCur(seated[0] ?? 0);
    if (!maps[legIndex]) await loadMap(booking.id, legIndex);
  }

  // A resumed booking with no details yet starts in the seats
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !resumed || step !== "seats") return;
    started.current = true;
    void loadMap(resumed.id, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  async function hold(list: (CabinClass | null)[] = cabins) {
    const blocked = problemsFor(list);
    if (busy) return;
    if (blocked.length) {
      setError(blocked[0]);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const held = await api<FlightBookingDetail>("/flight-bookings/hold", {
        method: "POST",
        body: { segments: legs.map((l, i) => ({ flightId: l.id, cabinClass: list[i] })), passengers: counts },
      });
      const url = new URL(window.location.href);
      url.search = `?booking=${held.id}`;
      window.history.replaceState(null, "", url.toString());
      const types = passengerTypes(held.passengerCounts);
      setBooking(held);
      setDrafts(types.map((t, i) => emptyDraft(t, held.passengers[i])));
      setPicks(legs.map(() => types.map(() => null)));
      setCur(0);
      setSeatLeg(0);
      setActive(0);
      await loadMap(held.id, 0);
      setStep("seats");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!booking || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api<FlightBookingDetail>("/flight-bookings", {
        method: "POST",
        body: {
          bookingId: booking.id,
          acceptPolicies: true,
          passengers: drafts.map(passengerBody),
        },
      });
      // The details are in; now the seats (the backend clears them when details change)
      for (let i = 0; i < legs.length; i++) {
        const chosen = (picks[i] ?? []).map((seat, passengerIndex) => ({ passengerIndex, seat })).filter((s): s is { passengerIndex: number; seat: string } => !!s.seat);
        if (!chosen.length) continue;
        try {
          await api(`/flight-bookings/${booking.id}/seat`, { method: "PATCH", body: { leg: LEGS[i], seats: chosen } });
        } catch (cause) {
          // Someone took a seat meanwhile: fresh map, those seats cleared, back to the deck
          const fresh = await loadMap(booking.id, i);
          const gone = new Set(fresh?.rows.flatMap((r) => r.seats).filter((s) => s.status === "taken").map((s) => s.seat));
          setPicks((all) => all.map((l, j) => (j === i ? l.map((s) => (s && gone.has(s) ? null : s)) : l)));
          setPolicies(false);
          setSeatLeg(i);
          setError(`${errorMessage(cause)} Pick another seat; your details are saved.`);
          return;
        }
      }
      const fresh = await api<FlightBookingDetail>(`/flight-bookings/${booking.id}`);
      setBooking(fresh);
      setPolicies(false);
      setStep("kiosk");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  /** A cabin picked on the plane; picking the one already chosen carries on */
  function pickCabin(id: CabinId) {
    if (busy) return;
    if (cabins[active] === CLASS_OF[id]) {
      goOn();
      return;
    }
    setCabins((list) => list.map((c, j) => (j === active ? CLASS_OF[id] : c)));
    setError(null);
    setWho(false);
  }

  /** The ticket button: on to the return's cabin, or hold the seats */
  function goOn() {
    if (busy || !cabins[active] || travellerProblem) return;
    setError(null);
    setWho(false);
    setHover(null);
    if (active < legs.length - 1) setActive(active + 1);
    else void hold(cabins);
  }

  /** Back from the seats: the outbound's seats, or the cabins (the old hold gives its seats back first) */
  async function backFromSeats() {
    if (busy) return;
    setError(null);
    setCard(null);
    setPolicies(false);
    if (seatLeg > 0) {
      void openLeg(seatLeg - 1);
      return;
    }
    // FLT-22: the hold left behind would keep these seats from the new one
    if (booking) {
      setBusy(true);
      try {
        await api(`/flight-bookings/${booking.id}/release-hold`, { method: "POST" });
      } catch (cause) {
        setError(errorMessage(cause));
        return;
      } finally {
        setBusy(false);
      }
    }
    const url = new URL(window.location.href);
    url.search = `?${new URLSearchParams({
      flight: legs[0].id,
      ...(legs[1] ? { return: legs[1].id } : {}),
      adults: String(counts.adults),
      children: String(counts.children),
      infants: String(counts.infants),
    })}`;
    window.history.replaceState(null, "", url.toString());
    setBooking(null);
    setMaps([null, null]);
    setActive(0);
    setStep("cabin");
  }

  /** Back from the kiosk to the seats (nothing paid): the plane flies in again */
  function backToSeats() {
    if (!booking || busy) return;
    const url = new URL(window.location.href);
    url.search = `?booking=${booking.id}`;
    window.history.replaceState(null, "", url.toString());
    setPayment(null);
    setStraightIn(false);
    setArrived(null);
    setError(null);
    setCard(null);
    setPolicies(false);
    void openLeg(0);
    setStep("seats");
  }

  // Everything the scene reads, kept current on each render
  const offered = leg.cabins.filter((c) => c.availableSeats > 0).map((c) => ID_OF[c.cabinClass]);
  const chosenCabin = leg.cabins.find((c) => c.cabinClass === cabins[active] && c.availableSeats > 0) ?? null;
  const focusSeat = legPicks[cur] ?? null;
  useEffect(() => {
    Object.assign(link.current, {
      scene: step === "cabin" ? "cabin" : step === "seats" ? "seats" : "away",
      facing: step === "seats" ? (seatLeg === 0 ? 1 : -1) : active === 0 ? 1 : -1,
      chosen: ID_OF[(step === "cabin" ? cabins[active] : cabins[seatLeg]) ?? "Economy"],
      hover,
      offered,
      onPick: pickCabin,
      onHover: (id: CabinId | null) => setHover(id),
      map: step === "seats" ? map : null,
      seatShow,
      focus: focusSeat,
      onSeat: pickSeat,
      onSeatHover: (seat: string | null) => setSeatHover(seat),
      inset: step === "seats" ? PANEL + 24 : 0,
      onArrived: (scene: Scene) => setArrived(scene),
    } satisfies Partial<JourneyLink>);
  });

  const unseated = seated.filter((i) => !legPicks[i]).length;
  const segment = booking?.segments[seatLeg];
  // Back at the kiosk after a reload: its wall is simply there, no plane
  const reloaded = step === "kiosk" && arrived !== "away" && straightIn;
  const kioskReady = step === "kiosk" && (arrived === "away" || reloaded);

  // On the way to the seats the header keeps showing the leg it was held
  // from (the last one; the seats start back on the first)
  const gone = step !== "cabin";
  const head = gone ? legs[legs.length - 1] : leg;
  const headBack = gone ? legs.length > 1 : active === 1;

  return (
    <div className="journey">
      <section ref={stage} className="booking-stage relative overflow-clip" aria-label="Your booking, on the plane">
        <div ref={host} className="absolute inset-0 select-none">
          <SceneGuard>
            <JourneyScene link={link} host={host} paused={false} />
          </SceneGuard>
        </div>

        {/* 1. The cabin, on the plane */}
        {step === "cabin" && (
          <>
            {CABIN_ZONES.map((zone) => {
              const cabin = leg.cabins.find((c) => ID_OF[c.cabinClass] === zone.id);
              // Only the classes this flight has
              if (!cabin) return null;
              const open = cabin.availableSeats > 0;
              const on = cabins[active] === CLASS_OF[zone.id];
              const more = open && hover === zone.id;
              return (
                <div
                  key={zone.id}
                  className="cabin-tag"
                  ref={(el) => {
                    link.current.labels[zone.id] = el;
                  }}
                >
                  <span className="cabin-tag-line" />
                  <span className="cabin-tag-dot" />
                  <button
                    type="button"
                    disabled={!open || busy}
                    aria-pressed={on}
                    aria-label={`${zone.label}, ${money(cabin.price, cabin.currency)}${open ? `, ${plural(cabin.availableSeats, "seat")} available` : ", sold out"}${on ? ", chosen" : ""}`}
                    data-on={on ? "" : undefined}
                    data-more={more ? "" : undefined}
                    onClick={() => open && pickCabin(zone.id)}
                    onPointerEnter={() => open && setHover(zone.id)}
                    onPointerLeave={() => setHover(null)}
                    onFocus={() => open && setHover(zone.id)}
                    onBlur={() => setHover(null)}
                    className="cabin-fare"
                  >
                    <span className="cabin-fare-head">
                      <span className="flex items-center justify-between gap-4">
                        <span className="font-display text-sm font-extrabold italic leading-tight">{zone.label}</span>
                        {on && <span className="cabin-fare-chosen">Chosen</span>}
                      </span>
                      <span className="block text-[0.68rem] font-bold uppercase tracking-[0.12em] opacity-80">{open ? money(cabin.price, cabin.currency) : "Sold out"}</span>
                    </span>
                    {open && (
                      <span className="cabin-fare-more" aria-hidden>
                        <span>
                          <span className="cabin-fare-lines">
                            <span className="block">
                              {cabin.freeBaggageAllowance
                                ? `${cabin.freeBaggageAllowance} × ${cabin.maxWeightPerBagKg} kg checked bag${cabin.freeBaggageAllowance > 1 ? "s" : ""}`
                                : "Cabin bag only"}
                            </span>
                            <span className="block">{plural(cabin.availableSeats, "seat")} available</span>
                          </span>
                          <span className="cabin-fare-go">
                            {on ? "Continue" : "Select cabin"}
                            <span className="text-magenta">→</span>
                          </span>
                        </span>
                      </span>
                    )}
                  </button>
                </div>
              );
            })}

            {chosenCabin && (
              <div className="journey-go" data-going={busy ? "" : undefined}>
                <button type="button" className="ticket-button" disabled={busy || !!travellerProblem} onClick={goOn}>
                  <span className="fare-stub">
                    <span className="block text-[0.6rem] font-bold uppercase tracking-[0.16em] text-navy/70">{legs.length > 1 ? (active === 0 ? "Outbound" : "Return") : "Your cabin"}</span>
                    <span className="block font-display text-base font-extrabold italic leading-tight">{chosenCabin.cabinClass}</span>
                    <span className="block text-[0.65rem] font-bold uppercase tracking-[0.12em] text-navy/80">{money(chosenCabin.price, chosenCabin.currency)}</span>
                  </span>
                  <span className="ticket-main">
                    {busy ? "Holding…" : active < legs.length - 1 ? "On to the return" : "Choose seats"}
                    <span className="ticket-arrow" aria-hidden>
                      →
                    </span>
                  </span>
                </button>
              </div>
            )}

            {(error ?? travellerProblem) && (
              <p role="alert" className="journey-alert">
                {error ?? travellerProblem}
              </p>
            )}
          </>
        )}

        {/* The route header stays up through the move to the seats, so it can
            fly up off the screen there rather than vanish */}
        {(step === "cabin" || step === "seats") && (
          <div className="journey-hud-top" data-going={busy || gone ? "" : undefined} data-gone={gone ? "" : undefined} inert={gone} aria-hidden={gone || undefined}>
            <div className="journey-route">
              <RouteChart
                from={{ code: head.departureAirport.iata, place: placeName(head.departureAirport.name), when: whenOf(head, "departure") }}
                to={{ code: head.arrivalAirport.iata, place: placeName(head.arrivalAirport.name), when: whenOf(head, "arrival") }}
                caption={`${head.flightNumber} · ${Math.floor(head.durationMinutes / 60)}h ${head.durationMinutes % 60}m`}
                back={headBack}
              />
            </div>
            <div className="journey-meta journey-ink">
              <span>{head.airline.name}</span>
              {legs.length > 1 && (
                <span className="flex gap-4" role="tablist" aria-label="Flight">
                  {legs.map((l, i) => (
                    <button key={l.id} type="button" role="tab" aria-selected={active === i} disabled={busy} onClick={() => setActive(i)} className="journey-chip">
                      {i === 0 ? "Outbound" : "Return"}
                      {cabins[i] && active !== i ? ` · ${cabins[i]}` : ""}
                    </button>
                  ))}
                </span>
              )}
              <span className="relative">
                <button type="button" className="journey-chip" disabled={busy} onClick={() => setWho((x) => !x)} aria-expanded={who}>
                  {[counts.adults && plural(counts.adults, "adult"), counts.children && plural(counts.children, "child", "children"), counts.infants && plural(counts.infants, "infant")].filter(Boolean).join(", ")}
                </button>
                {who && (
                  <div role="dialog" aria-label="Travellers" className="panel absolute left-0 top-full z-20 mt-3 grid w-[32rem] max-w-[86vw] gap-4 bg-cream-light p-4 normal-case tracking-normal [text-shadow:none] sm:grid-cols-3">
                    <Counter label="Adults" hint="12 and over" value={counts.adults} min={1} disabled={busy} onChange={(adults) => setCounts((c) => ({ ...c, adults }))} />
                    <Counter label="Children" hint="2 to 11" value={counts.children} min={0} disabled={busy} onChange={(children) => setCounts((c) => ({ ...c, children }))} />
                    <Counter label="Infants" hint="Under 2, on a lap" value={counts.infants} min={0} disabled={busy} onChange={(infants) => setCounts((c) => ({ ...c, infants }))} />
                  </div>
                )}
              </span>
              <span className="ml-auto font-display text-2xl font-extrabold italic normal-case tracking-[-0.02em]">
                {money(estimate, currency)}
                <span className="ml-2 font-body text-[0.65rem] font-bold uppercase not-italic tracking-[0.12em] opacity-80">estimated</span>
              </span>
            </div>
            <p className="journey-ink mt-3 font-display text-lg font-extrabold italic" aria-live="polite">
              {busy ? "Holding your seats…" : legs.length > 1 ? `Pick a cabin for the ${active === 0 ? "outbound" : "return"} flight` : "Pick a cabin on the plane"}
            </p>
          </div>
        )}

        {/* 2. The seats, inside the cabin */}
        {step === "seats" && booking && (
          <>
            {map?.rows.map((r) => (
              <span
                key={r.row}
                ref={(el) => {
                  if (el) link.current.rowEls.set(r.row, el);
                  else link.current.rowEls.delete(r.row);
                }}
                className="journey-row"
                aria-hidden
              >
                {r.row}
              </span>
            ))}
            <p className="journey-hint">{unseated ? `Tap a free seat for ${drafts[cur]?.firstName || `passenger ${cur + 1}`}. Drag or scroll to walk the aisle.` : "Everyone has a seat on this flight."}</p>
            <aside className={`journey-panel journey-manifest ${arrived === "seats" || map ? "journey-panel-in" : ""}`} aria-label="Seats" style={{ width: PANEL }}>
              {/* The flight */}
              <section className="manifest-zone" aria-label="Flight">
                <p className={ui.label}>
                  {seatLeg === 0 ? "Outbound" : "Return"} · {segment?.flightNumber} · {segment?.cabinClass}
                </p>
                {segment && (
                  <>
                    <p className="journey-ticket-route">
                      <span>{segment.origin.iata}</span>
                      <i aria-hidden />
                      <span>{segment.destination.iata}</span>
                    </p>
                    <p className="flex justify-between text-xs font-semibold text-navy/75">
                      <span>
                        {localDay(segment.departureLocal.date)} · {segment.departureLocal.time.slice(0, 5)}
                      </span>
                      <span>Lands {segment.arrivalLocal.time.slice(0, 5)}</span>
                    </p>
                  </>
                )}
              </section>

              {/* The hold */}
              {booking.holdExpiresAt && (
                <section className="manifest-zone manifest-hold" aria-label="Seat hold">
                  <HoldTimer expiresAt={booking.holdExpiresAt} />
                </section>
              )}

              {/* Who sits where: the body of the sheet */}
              <section className="manifest-zone" aria-label="Passengers">
                <div className="flex items-center justify-between gap-3">
                  <p className={ui.label}>Passengers</p>
                  <ul className="manifest-key" aria-label="Seat colours">
                    <li><i className="seat-key bg-[#3B4884]" /><span>Free</span></li>
                    <li><i className="seat-key bg-[#D9CFDF]" /><span>Taken</span></li>
                    <li><i className="seat-key bg-magenta" /><span>Yours</span></li>
                  </ul>
                </div>
                <ol className="manifest-list">
                  {types.map((t, i) => {
                    const d = drafts[i];
                    const name = `${d.firstName} ${d.lastName}`.trim();
                    const lap = t === "infant";
                    const isCur = i === cur && !lap;
                    const seat = lap ? null : legPicks[i] ?? null;
                    const kind = seat ? seatKind(seat, map?.seatLetters) : "";
                    return (
                      <li key={i} className="traveller-row" data-on={isCur ? "" : undefined}>
                        <button type="button" disabled={lap} onClick={() => setCur(i)} className="min-w-0 flex-1 text-left">
                          <span className="block text-[0.65rem] font-bold uppercase tracking-[0.12em] text-navy/60">{PASSENGER_LABEL[t]}</span>
                          <span className="block truncate font-display text-lg font-extrabold italic leading-tight tracking-[-0.02em] text-navy">{name || `Passenger ${i + 1}`}</span>
                          <span className="mt-0.5 block text-xs font-semibold text-navy/70">
                            {lap ? "Travels on a lap" : seat ? "Seated" : isCur ? "Choosing now: tap a free seat" : "Waiting for a seat"}
                          </span>
                        </button>
                        {/* The seat box only once there is a seat (or a lap) */}
                        {(seat || lap) && (
                          <span className="manifest-seat">
                            <span className="block font-display text-xl font-extrabold italic leading-none">{lap ? "Lap" : seat}</span>
                            <span className="mt-1 block text-[0.6rem] font-bold uppercase tracking-[0.12em] opacity-70">{lap ? "No seat" : kind || "Seat"}</span>
                          </span>
                        )}
                        {/* Missing details: a real button that asks for them; done: a quiet edit link */}
                        {draftProblems(d, booking).length ? (
                          <button type="button" className="manifest-details" onClick={() => setCard(i)}>
                            Add details
                          </button>
                        ) : (
                          <button type="button" className={ui.link} onClick={() => setCard(i)}>
                            Edit
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </section>

              {/* Where things stand */}
              <section className="manifest-zone" aria-label="Summary">
                <dl className="manifest-facts">
                  <div>
                    <dt>Seats chosen</dt>
                    <dd>
                      {seated.length - unseated} / {seated.length}
                    </dd>
                  </div>
                  <div>
                    <dt>Cabin</dt>
                    <dd>{segment?.cabinClass}</dd>
                  </div>
                  {booking.policies[seatLeg] && (
                    <div>
                      <dt>Included</dt>
                      <dd>
                        {booking.policies[seatLeg].baggage.includedBags
                          ? `${plural(booking.policies[seatLeg].baggage.includedBags, "checked bag")}, ${booking.policies[seatLeg].baggage.maxKgPerBag} kg each`
                          : "Cabin bag only"}
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>Next</dt>
                    <dd>
                      {unseated
                        ? `Pick a seat for ${drafts[cur]?.firstName || `passenger ${cur + 1}`}`
                        : seatLeg === 0 && legs.length > 1
                          ? "On to the return flight's seats"
                          : "Passenger details"}
                    </dd>
                  </div>
                </dl>
              </section>

              {error && (
                <section className="manifest-zone" aria-label="Problem">
                  <p role="alert" className={ui.error}>
                    {error}
                  </p>
                </section>
              )}
              {map && !map.canSelect && map.reason && booking.detailsSubmittedAt && (
                <section className="manifest-zone" aria-label="Note">
                  <p className={ui.note}>{map.reason}</p>
                </section>
              )}
            </aside>

            {/* One ticket, torn in two: back on the stub, on along the rest */}
            <div className="journey-nav">
              <div className="ticket-button ticket-split" role="group" aria-label="Seats">
                <button type="button" className="fare-stub ticket-half" disabled={busy} onClick={backFromSeats}>
                  <span className="ticket-arrow ticket-arrow-back" aria-hidden>
                    ←
                  </span>
                  {seatLeg > 0 ? "Outbound seats" : "Change cabin"}
                </button>
                <button type="button" className="ticket-main ticket-half" disabled={busy} onClick={() => legDone(seatLeg)}>
                  {unseated ? "Let the airline choose" : seatLeg === 0 && legs.length > 1 ? "On to the return" : "Continue"}
                  <span className="ticket-arrow" aria-hidden>
                    →
                  </span>
                </button>
              </div>
            </div>

            {card !== null && (
              <PassengerCard
                key={card}
                booking={booking}
                index={card}
                count={types.length}
                draft={drafts[card]}
                seats={legs.map((_, l) => picks[l]?.[card] ?? null)}
                onSave={(d) => saveCard(card, d)}
                onClose={() => setCard(null)}
              />
            )}
            {policies && <PoliciesCard booking={booking} busy={busy} error={error} onAccept={submit} onClose={() => setPolicies(false)} />}
          </>
        )}

        {/* 3. The terminal: the page pulls back from its window once the roof
            has closed. It loads, unseen, while the plane comes down */}
        {step === "kiosk" && booking && (
          <div className="terminal-wall" data-loading={kioskReady ? undefined : ""} inert={!kioskReady}>
            <JourneyKiosk
              booking={booking}
              resumePayment={payment}
              zoom={!reloaded}
              arrived={kioskReady}
              windowRef={(el) => {
                link.current.windowEl = el;
              }}
              onBack={backToSeats}
            />
          </div>
        )}
      </section>
    </div>
  );
}
