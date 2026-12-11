"use client";

import { FormEvent, useState } from "react";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { flightUi as ui } from "./ui";

export function BaggagePolicyForm({ airlineId }: { airlineId: string }) {
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage(""); const values = new FormData(event.currentTarget);
    try { await api(`/airlines/${airlineId}/baggage-policy`, { method: "PUT", body: {
      extraBagPrice: Number(values.get("extraBagPrice")), maxExtraBagsPerPassenger: Number(values.get("maxExtraBagsPerPassenger")),
    }}); setMessage("Baggage policy updated."); }
    catch (error) { setMessage(errorMessage(error)); } finally { setBusy(false); }
  }
  return <form onSubmit={submit} className={ui.card}>
    <h2 className={ui.subtitle}>Extra baggage policy</h2>
    <p className={ui.muted}>Submitting replaces the airline-level extra baggage price and passenger limit.</p>
    <label className={ui.label}>Price per extra bag<input name="extraBagPrice" type="number" min="0.01" step="0.01" required className={ui.input} /></label>
    <label className={ui.label}>Maximum extra bags per passenger<input name="maxExtraBagsPerPassenger" type="number" min="0" max="10" required className={ui.input} /></label>
    {message && <p role="status" className={message.includes("updated") ? ui.success : ui.error}>{message}</p>}
    <button disabled={busy} className="btn-slant" type="submit"><span>{busy ? "Saving..." : "Save baggage policy"}</span></button>
  </form>;
}
