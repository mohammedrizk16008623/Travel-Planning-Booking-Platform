"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { bookingStatuses } from "./types";
import { ui } from "./ui";

export function BookingFilters({ query }: { query: string }) {
  const params = new URLSearchParams(query);
  const [error, setError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    const values = new FormData(event.currentTarget);
    const startDate = String(values.get("startDate") ?? "");
    const endDate = String(values.get("endDate") ?? "");

    if (startDate && endDate && startDate > endDate) {
      event.preventDefault();
      setError("The end date must be on or after the start date.");
      const field = event.currentTarget.elements.namedItem("endDate");
      if (field instanceof HTMLInputElement) field.focus();
    }
  }

  return (
    <form action="/admin/bookings" onSubmit={submit} className={`${ui.card} grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-4`}>
      <div>
        <label htmlFor="booking-type" className={ui.label}>Booking type</label>
        <select className={ui.input} id="booking-type" name="type" defaultValue={params.get("type") ?? ""}>
          <option value="">Flights and hotels</option>
          <option value="flight">Flights</option>
          <option value="hotel">Hotels</option>
        </select>
      </div>
      <div>
        <label htmlFor="booking-status" className={ui.label}>Status</label>
        <select className={ui.input} id="booking-status" name="status" defaultValue={params.get("status") ?? ""}>
          <option value="">All statuses</option>
          {bookingStatuses.map((status) => <option key={status} value={status}>{status}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="booking-start" className={ui.label}>Departure / check-in from</label>
        <input className={ui.input} type="date" id="booking-start" name="startDate"
          defaultValue={params.get("startDate") ?? ""} onChange={() => setError("")} />
      </div>
      <div>
        <label htmlFor="booking-end" className={ui.label}>Departure / check-in through</label>
        <input className={ui.input} type="date" id="booking-end" name="endDate"
          defaultValue={params.get("endDate") ?? ""} onChange={() => setError("")}
          aria-invalid={Boolean(error)} aria-describedby={error ? "booking-dates-error" : undefined} />
      </div>
      {error && (
        <p className={`${ui.error} sm:col-span-2 lg:col-span-4`} role="alert" id="booking-dates-error">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4">
        <button className={ui.button}>Apply filters</button>
        <Link href="/admin/bookings" className={ui.secondary} prefetch={false}>Clear</Link>
        <p className={`${ui.muted} self-center`}>Dates include the entire selected end date in UTC.</p>
      </div>
    </form>
  );
}