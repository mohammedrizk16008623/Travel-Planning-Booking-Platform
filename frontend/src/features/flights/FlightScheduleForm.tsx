"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { AirportSelect } from "./AirportSelect";
import type { Airport, FlightDetails } from "./types";
import { flightUi as ui } from "./ui";

const localValue = (value: { date: string; time: string }) => `${value.date}T${value.time.slice(0, 5)}`;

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
  return <form onSubmit={submit} className={ui.card}>
    <h2 className={ui.subtitle}>Schedule and route</h2>
    <div className="grid gap-4 sm:grid-cols-2"><AirportSelect airports={airports} label="Departure airport" name="departureAirport" defaultValue={flight.departureAirport.iata} disabled={!editable} /><AirportSelect airports={airports} label="Arrival airport" name="arrivalAirport" defaultValue={flight.arrivalAirport.iata} disabled={!editable} /></div>
    <div className="grid gap-4 sm:grid-cols-2"><label className={ui.label}>Departure local time<input disabled={!editable} name="departureLocalDateTime" type="datetime-local" defaultValue={localValue(flight.departureTimeLocal)} className={ui.input} /></label><label className={ui.label}>Arrival local time<input disabled={!editable} name="arrivalLocalDateTime" type="datetime-local" defaultValue={localValue(flight.arrivalTimeLocal)} className={ui.input} /></label></div>
    {message && <p role="status" className={message.includes("updated") ? ui.success : ui.error}>{message}</p>}
    <button disabled={!editable || busy} className="btn-slant"><span>{busy ? "Saving..." : "Update schedule"}</span></button>
  </form>;
}
