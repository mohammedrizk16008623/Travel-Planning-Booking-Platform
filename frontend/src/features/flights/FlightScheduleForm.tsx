"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { AirportSelect } from "./AirportSelect";
import type { Airport, FlightDetails } from "./types";
import { flightUi as ui } from "./ui";

const localValue = (value: string) => value.slice(0, 16);

export function FlightScheduleForm({ flight, airports }: { flight: FlightDetails; airports: Airport[] }) {
  const router = useRouter(); const editable = flight.status === "Scheduled";
  const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage(""); const data = new FormData(event.currentTarget);
    try { await api(`/flights/${flight.id}`, { method: "PATCH", body: {
      departureAirport: data.get("departureAirport"), arrivalAirport: data.get("arrivalAirport"),
      departureLocalDateTime: data.get("departureLocalDateTime"), arrivalLocalDateTime: data.get("arrivalLocalDateTime"),
    }}); setMessage("Flight schedule updated."); router.refresh(); }
    catch (error) { setMessage(errorMessage(error)); } finally { setBusy(false); }
  }
  return <form onSubmit={submit} className={ui.sheet}>
    <div><p className={ui.eyebrow}>Schedule</p><h2 className={ui.subtitle}>Route and times</h2></div>
    <div className="grid gap-5 sm:grid-cols-2"><AirportSelect airports={airports} label="From" name="departureAirport" defaultValue={flight.departureAirport.iata} disabled={!editable} /><AirportSelect airports={airports} label="To" name="arrivalAirport" defaultValue={flight.arrivalAirport.iata} disabled={!editable} /></div>
    <div className="grid gap-5 sm:grid-cols-2"><label className={ui.label}>Departs, local time<input disabled={!editable} name="departureLocalDateTime" type="datetime-local" defaultValue={localValue(flight.departureTimeLocal)} className={ui.input} /></label><label className={ui.label}>Lands, local time<input disabled={!editable} name="arrivalLocalDateTime" type="datetime-local" defaultValue={localValue(flight.arrivalTimeLocal)} className={ui.input} /></label></div>
    {message && <p role="status" className={message.includes("updated") ? ui.success : ui.error}>{message}</p>}
    <div className={ui.actions}><button disabled={!editable || busy} className="btn-slant"><span>{busy ? "Saving…" : "Save route and times"}</span></button></div>
  </form>;
}
