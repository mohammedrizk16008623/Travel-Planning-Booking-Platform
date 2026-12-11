"use client";

import { FormEvent, useState } from "react";
import { api } from "@/features/platform/client";
import type { MyAirline } from "@/features/flight-bookings/types";
import { errorMessage } from "@/features/platform/errors";
import { flightUi as ui } from "./ui";

export function BaggagePolicyForm({ airlineId, policy }: { airlineId: string; policy: MyAirline["baggagePolicy"] }) {
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage(""); const values = new FormData(event.currentTarget);
    try { await api(`/airlines/${airlineId}/baggage-policy`, { method: "PUT", body: {
      extraBagPrice: Number(values.get("extraBagPrice")), maxExtraBagsPerPassenger: Number(values.get("maxExtraBagsPerPassenger")),
    }}); setMessage("Baggage policy updated."); }
    catch (error) { setMessage(errorMessage(error)); } finally { setBusy(false); }
  }
  return <form onSubmit={submit} className={ui.sheet}>
    <div><p className={ui.eyebrow}>Baggage rules</p><h2 className={ui.subtitle}>Extra baggage</h2>
      <p className={`${ui.muted} mt-1`}>Saving replaces the airline&apos;s price per extra bag and the most extra bags one passenger may add.</p></div>
    <div className="grid gap-5 sm:grid-cols-2">
      <label className={ui.label}>Price per extra bag<input name="extraBagPrice" type="number" inputMode="decimal" min="0.01" step="0.01" required defaultValue={policy?.extraBagPrice} className={ui.input} /></label>
      <label className={ui.label}>Most extra bags per passenger<input name="maxExtraBagsPerPassenger" type="number" inputMode="numeric" min="0" max="10" required defaultValue={policy?.maxExtraBagsPerPassenger} className={ui.input} /></label>
    </div>
    {message && <p role="status" className={message.includes("updated") ? ui.success : ui.error}>{message}</p>}
    <div className={ui.actions}><button disabled={busy} className="btn-slant" type="submit"><span>{busy ? "Saving…" : "Save baggage rules"}</span></button></div>
  </form>;
}
