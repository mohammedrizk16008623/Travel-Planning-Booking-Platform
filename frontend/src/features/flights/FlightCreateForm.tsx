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
  return <form onSubmit={submit} className={ui.sheet}>
    <label className={`${ui.label} max-w-56`}>Flight number<input name="flightNumber" required maxLength={10} placeholder="ZZ101" className={`${ui.input} font-display text-lg font-extrabold italic uppercase`} /></label>
    <div className="grid gap-5 border-t-[1.5px] border-dashed border-navy/30 pt-5 sm:grid-cols-2"><AirportSelect airports={airports} label="From" name="departureAirport" /><AirportSelect airports={airports} label="To" name="arrivalAirport" /></div>
    <div className="grid gap-5 sm:grid-cols-2"><label className={ui.label}>Departs, local time<input name="departureLocalDateTime" type="datetime-local" required className={ui.input} /></label><label className={ui.label}>Lands, local time<input name="arrivalLocalDateTime" type="datetime-local" required className={ui.input} /></label></div>
    <p className={`${ui.muted} border-l-[3px] border-navy/30 pl-3`}>Enter each time as the clock reads at that airport. The server turns it into UTC with the airport&apos;s official time zone.</p>
    {message && <p role="alert" className={ui.error}>{message}</p>}
    <div className={ui.actions}><button disabled={busy} className="btn-slant"><span>{busy ? "Scheduling…" : "Schedule flight"}</span></button><span className={ui.muted}>Add its cabins on the next page.</span></div>
  </form>;
}
