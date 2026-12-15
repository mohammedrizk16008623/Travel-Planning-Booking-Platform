"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { CABIN_CLASSES, type FlightCabin, type FlightDetails } from "./types";
import { flightUi as ui } from "./ui";

export function FlightCabinManager({ flight }: { flight: FlightDetails }) {
  const router = useRouter(); const editable = flight.status === "Scheduled";
  // FLT-04: each class once per flight, so only the ones not used yet are offered
  const unused = CABIN_CLASSES.filter((item) => !flight.cabins.some((cabin) => cabin.cabinClass === item));
  const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  async function addCabin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage(""); const form = event.currentTarget; const data = new FormData(form);
    try { await api(`/flights/${flight.id}/cabins`, { method: "POST", body: {
      cabinClass: data.get("cabinClass"), totalSeats: Number(data.get("totalSeats")), price: Number(data.get("price")),
      freeBaggageAllowance: Number(data.get("freeBaggageAllowance")), maxWeightPerBagKg: Number(data.get("maxWeightPerBagKg")),
    }}); form.reset(); setMessage("Cabin added."); router.refresh(); }
    catch (error) { setMessage(errorMessage(error)); } finally { setBusy(false); }
  }
  async function updateCabin(event: FormEvent<HTMLFormElement>, cabin: FlightCabin) {
    event.preventDefault(); setBusy(true); setMessage(""); const data = new FormData(event.currentTarget);
    try { await api(`/flights/${flight.id}/cabins/${cabin.id}`, { method: "PATCH", body: { totalSeats: Number(data.get("totalSeats")), price: Number(data.get("price")) }}); setMessage(`${cabin.cabinClass} updated.`); router.refresh(); }
    catch (error) { setMessage(errorMessage(error)); } finally { setBusy(false); }
  }
  return <div className="space-y-6">
    {!editable && <p className={ui.error}>Cabins cannot be changed because this flight is {flight.status.toLowerCase()}.</p>}
    {message && <p role="status" className={message.includes("updated") || message.includes("added") ? ui.success : ui.error}>{message}</p>}
    <section className={ui.sheet}>
      <div><p className={ui.eyebrow}>Seats and fares</p><h2 className={ui.subtitle}>Cabins</h2></div>
      {flight.cabins.length === 0
        ? <p className={ui.muted}>No cabins yet. Add one below so passengers can book this flight.</p>
        : <ul className="border-t-[1.5px] border-navy">{flight.cabins.map((cabin) => <li key={cabin.id} className="border-b border-dashed border-navy/25 py-4 last:border-b-0">
          <form onSubmit={(event) => updateCabin(event, cabin)} className="grid grid-cols-2 items-end gap-x-5 gap-y-4 sm:grid-cols-[minmax(0,1.2fr)_1fr_1fr_auto]">
            <div className="col-span-2 sm:col-span-1">
              <h3 className="font-display text-lg font-extrabold italic text-navy">{cabin.cabinClass}</h3>
              <p className="text-xs text-navy/60">{cabin.totalSeats - cabin.availableSeats} booked or held · {cabin.freeBaggageAllowance} free {cabin.freeBaggageAllowance === 1 ? "bag" : "bags"}, {cabin.maxWeightPerBagKg} kg</p>
            </div>
            <label className={ui.label}>Seats<input disabled={!editable} name="totalSeats" type="number" inputMode="numeric" min={cabin.totalSeats - cabin.availableSeats} defaultValue={cabin.totalSeats} className={ui.input} /></label>
            <label className={ui.label}>Price<input disabled={!editable} name="price" type="number" inputMode="decimal" min="0.01" step="0.01" defaultValue={cabin.price} className={ui.input} /></label>
            <button disabled={!editable || busy} className="btn-slant-ghost col-span-2 justify-self-start text-sm sm:col-span-1">Save</button>
          </form>
        </li>)}</ul>}
    </section>
    {unused.length > 0 && <form onSubmit={addCabin} className={ui.sheet}>
      <h2 className={ui.subtitle}>Add a cabin</h2>
      <div className="grid grid-cols-2 gap-5 lg:grid-cols-5">
        <label className={`${ui.label} col-span-2 lg:col-span-1`}>Class<select disabled={!editable} name="cabinClass" className={ui.input}>{unused.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label className={ui.label}>Seats<input disabled={!editable} name="totalSeats" type="number" inputMode="numeric" min="1" required className={ui.input} /></label>
        <label className={ui.label}>Price<input disabled={!editable} name="price" type="number" inputMode="decimal" min="0.01" step="0.01" required className={ui.input} /></label>
        <label className={ui.label}>Free bags<input disabled={!editable} name="freeBaggageAllowance" type="number" inputMode="numeric" min="0" required className={ui.input} /></label>
        <label className={ui.label}>Kg per bag<input disabled={!editable} name="maxWeightPerBagKg" type="number" inputMode="decimal" min="0.01" step="0.01" required className={ui.input} /></label>
      </div>
      <div className={ui.actions}><button disabled={!editable || busy} className="btn-slant"><span>Add cabin</span></button></div>
    </form>}
  </div>;
}
