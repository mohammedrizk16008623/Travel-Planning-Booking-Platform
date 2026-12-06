"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ui } from "@/features/platform/ui";
import { bookingStatuses } from "./types";

export function BookingFilters({ query }: { query: string }) {
  const params = new URLSearchParams(query);
  const [startDate, setStartDate] = useState(params.get("startDate") ?? "");
  const [endDate, setEndDate] = useState(params.get("endDate") ?? "");
  const [error, setError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    if (startDate && endDate && startDate > endDate) {
      event.preventDefault();
      setError("The end date must be on or after the start date.");
      (event.currentTarget.elements.namedItem("endDate") as HTMLInputElement).focus();
    }
  }

  return <form action="/admin/bookings" onSubmit={submit} className={`${ui.card} grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-4`}>
    <div><label htmlFor="booking-type" className={ui.label}>Booking type</label><select className={ui.input} id="booking-type" name="type" defaultValue={params.get("type") ?? ""}><option value="">Flights and hotels</option><option value="flight">Flights</option><option value="hotel">Hotels</option></select></div>
    <div><label htmlFor="booking-status" className={ui.label}>Status</label><select className={ui.input} id="booking-status" name="status" defaultValue={params.get("status") ?? ""}><option value="">All statuses</option>{bookingStatuses.map((status) => <option key={status} value={status}>{status}</option>)}</select></div>
    <div><label htmlFor="booking-start" className={ui.label}>Departure / check-in from</label><input className={ui.input} type="date" id="booking-start" name="startDate" value={startDate} onChange={(event) => { setStartDate(event.target.value); setError(""); }} /></div>
    <div><label htmlFor="booking-end" className={ui.label}>Departure / check-in through</label><input className={ui.input} type="date" id="booking-end" name="endDate" value={endDate} onChange={(event) => { setEndDate(event.target.value); setError(""); }} aria-invalid={Boolean(error)} aria-describedby={error ? "booking-dates-error" : undefined} /></div>
    {error && <p className="text-sm text-red-700 sm:col-span-2 lg:col-span-4" role="alert" id="booking-dates-error">{error}</p>}
    <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4"><button className={ui.button}>Apply filters</button><Link href="/admin/bookings" className={ui.secondary} prefetch={false}>Clear</Link><p className={`${ui.muted} self-center`}>Date filters include the entire selected end date (UTC).</p></div>
  </form>;
}
