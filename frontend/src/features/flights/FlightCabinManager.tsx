"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { CABIN_CLASSES, type FlightCabin, type FlightDetails } from "./types";
import { flightUi as ui } from "./ui";

export function FlightCabinManager({ flight }: { flight: FlightDetails }) {
  const router = useRouter(); const editable = flight.status === "Scheduled";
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
    <section className="space-y-4"><h2 className={ui.subtitle}>Cabin inventory</h2>{flight.cabins.map((cabin) => <form key={cabin.id} onSubmit={(event) => updateCabin(event, cabin)} className={`${ui.card} grid gap-4 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end`}><h3 className="font-display text-lg font-extrabold italic text-navy">{cabin.cabinClass}</h3><label className={ui.label}>Total seats<input disabled={!editable} name="totalSeats" type="number" min={cabin.totalSeats - cabin.availableSeats} defaultValue={cabin.totalSeats} className={ui.input} /></label><label className={ui.label}>Price<input disabled={!editable} name="price" type="number" min="0.01" step="0.01" defaultValue={cabin.price} className={ui.input} /></label><button disabled={!editable || busy} className="btn-slant-ghost">Update</button></form>)}</section>
    <form onSubmit={addCabin} className={ui.card}><h2 className={ui.subtitle}>Add cabin</h2><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5"><label className={ui.label}>Class<select disabled={!editable} name="cabinClass" className={ui.input}>{CABIN_CLASSES.map((item) => <option key={item}>{item}</option>)}</select></label><label className={ui.label}>Seats<input disabled={!editable} name="totalSeats" type="number" min="1" required className={ui.input} /></label><label className={ui.label}>Price<input disabled={!editable} name="price" type="number" min="0.01" step="0.01" required className={ui.input} /></label><label className={ui.label}>Free bags<input disabled={!editable} name="freeBaggageAllowance" type="number" min="0" required className={ui.input} /></label><label className={ui.label}>Max kg per bag<input disabled={!editable} name="maxWeightPerBagKg" type="number" min="0.01" step="0.01" required className={ui.input} /></label></div><button disabled={!editable || busy} className="btn-slant"><span>Add cabin</span></button></form>
  </div>;
}
