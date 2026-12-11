"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import type { Airport } from "./types";
import { AirportSelect } from "./AirportSelect";
import { flightUi as ui } from "./ui";

export function FlightCreateForm({ airlineId, airports }: { airlineId: string; airports: Airport[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    const data = new FormData(event.currentTarget);
    try {
      const flight = await api<{ id: string; airlineId: string }>("/flights", { method: "POST", body: {
        flightNumber: String(data.get("flightNumber")).toUpperCase(),
        departureAirport: data.get("departureAirport"), arrivalAirport: data.get("arrivalAirport"),
        departureLocalDateTime: data.get("departureLocalDateTime"), arrivalLocalDateTime: data.get("arrivalLocalDateTime"),
      }});
      router.push(`/account/airline/${flight.airlineId || airlineId}/flights/${flight.id}`);
    } catch (error) { setMessage(errorMessage(error)); } finally { setBusy(false); }
  }
  return <form onSubmit={submit} className={ui.card}>
    <label className={ui.label}>Flight number<input name="flightNumber" required maxLength={10} className={`${ui.input} uppercase`} /></label>
    <div className="grid gap-4 sm:grid-cols-2"><AirportSelect airports={airports} label="Departure airport" name="departureAirport" /><AirportSelect airports={airports} label="Arrival airport" name="arrivalAirport" /></div>
    <div className="grid gap-4 sm:grid-cols-2"><label className={ui.label}>Departure local date and time<input name="departureLocalDateTime" type="datetime-local" required className={ui.input} /></label><label className={ui.label}>Arrival local date and time<input name="arrivalLocalDateTime" type="datetime-local" required className={ui.input} /></label></div>
    <p className={ui.muted}>Enter each time as it appears locally at its airport. The server converts it using the official airport IANA time zone.</p>
    {message && <p role="alert" className={ui.error}>{message}</p>}
    <button disabled={busy} className="btn-slant"><span>{busy ? "Scheduling..." : "Schedule flight"}</span></button>
  </form>;
}
