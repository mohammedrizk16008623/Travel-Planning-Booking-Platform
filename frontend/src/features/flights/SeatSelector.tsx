"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import type { SeatMap } from "./types";
import { flightUi as ui } from "./ui";

export function SeatSelector({ bookingId, legs }: { bookingId: string; legs: ("outbound" | "return")[] }) {
  const [leg, setLeg] = useState<"outbound" | "return">("outbound");
  const [map, setMap] = useState<SeatMap | null>(null);
  const [active, setActive] = useState(0);
  const [choices, setChoices] = useState<Record<number, string>>({});
  const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    api<SeatMap>(`/flight-bookings/${bookingId}/seats?leg=${leg}`).then((data) => {
      if (!current) return; setMap(data); setChoices(Object.fromEntries(data.passengers.filter((p) => p.seat).map((p) => [p.passengerIndex, p.seat!] ))); setActive(data.passengers.find((p) => p.type !== "Infant")?.passengerIndex ?? 0);
    }).catch((error) => current && setMessage(errorMessage(error)));
    return () => { current = false; };
  }, [bookingId, leg]);
  const chosenSeats = useMemo(() => new Set(Object.values(choices)), [choices]);
  function choose(seat: string) { if (!map?.canSelect) return; setChoices((old) => ({ ...old, [active]: seat })); }
  async function save() {
    if (!map) return; setBusy(true); setMessage("");
    try { await api(`/flight-bookings/${bookingId}/seat`, { method: "PATCH", body: { leg, seats: Object.entries(choices).map(([passengerIndex, seat]) => ({ passengerIndex: Number(passengerIndex), seat })) }}); setMessage("Seats saved."); }
    catch (error) { setMessage(errorMessage(error)); } finally { setBusy(false); }
  }
  return <section className="panel space-y-5 p-5">
    <div className="flex flex-wrap items-end justify-between gap-4"><div><p className={ui.eyebrow}>Optional</p><h2 className={ui.subtitle}>Choose seats</h2></div>{legs.length > 1 && <label className={ui.label}>Flight leg<select value={leg} onChange={(event) => { setMap(null); setMessage(""); setLeg(event.target.value as "outbound" | "return"); }} className={ui.input}><option value="outbound">Outbound</option><option value="return">Return</option></select></label>}</div>
    {message && <p role="status" className={message === "Seats saved." ? ui.success : ui.error}>{message}</p>}
    {!map && !message && <p role="status">Loading seat map...</p>}
    {map && <>
      <p className={ui.muted}>{map.flightNumber} - {map.cabinClass} - {map.seatsFree} seats free</p>
      {!map.canSelect && <p className={ui.error}>{map.reason ?? "Seat selection is not available."}</p>}
      <div className="flex flex-wrap gap-2">{map.passengers.map((passenger) => <button key={passenger.passengerIndex} type="button" disabled={passenger.type === "Infant"} onClick={() => setActive(passenger.passengerIndex)} className={`border-[1.5px] px-3 py-2 text-sm font-bold ${active === passenger.passengerIndex ? "border-magenta bg-cream text-magenta-deep" : "border-navy/30 text-navy"} disabled:opacity-45`}>{passenger.name}: {passenger.type === "Infant" ? "lap infant" : choices[passenger.passengerIndex] ?? "select"}</button>)}</div>
      <div className="overflow-x-auto"><div className="mx-auto grid min-w-80 gap-2" style={{ gridTemplateColumns: `repeat(${map.seatLetters.length}, minmax(2.5rem, 1fr))` }} aria-label={`${map.flightNumber} seat map`}>
        {map.rows.flatMap((row) => row.seats.map((seat) => {
          const selected = choices[active] === seat.seat; const assigned = chosenSeats.has(seat.seat); const unavailable = seat.status === "taken" || (assigned && !selected);
          return <button key={seat.seat} type="button" onClick={() => choose(seat.seat)} disabled={!map.canSelect || unavailable} aria-pressed={selected} className={`min-h-10 border-[1.5px] text-xs font-bold ${selected ? "border-magenta bg-magenta text-cream-light" : unavailable ? "border-navy/15 bg-navy/10 text-navy/35" : "border-navy bg-cream-light text-navy hover:border-magenta"}`}>{seat.seat}</button>;
        }))}
      </div></div>
      <button type="button" onClick={save} disabled={!map.canSelect || busy || Object.keys(choices).length === 0} className="btn-slant"><span>{busy ? "Saving..." : "Save seats"}</span></button>
    </>}
  </section>;
}
