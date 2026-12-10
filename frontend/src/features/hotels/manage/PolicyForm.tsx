"use client";

import { useState } from "react";

import { api } from "@/features/platform/client";
import { ui } from "@/features/platform/ui";

import type { CancellationTier, HotelPolicy } from "../types";
import { Status } from "./Status";
import { useAction } from "./useAction";

type Row = { days: string; refund: string };
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

function check(checkIn: string, checkOut: string, rows: Row[]): CancellationTier[] | string {
  if (!TIME.test(checkIn) || !TIME.test(checkOut)) return "Enter check-in and check-out times as HH:mm.";
  const tiers: CancellationTier[] = [];
  for (const row of rows) {
    const days = Number(row.days);
    const refund = Number(row.refund);
    if (row.days === "" || !Number.isInteger(days) || days < 0) return "Days before check-in must be a whole number of 0 or more.";
    if (row.refund === "" || !Number.isInteger(refund) || refund < 0 || refund > 100) return "Refund must be a whole percentage from 0 to 100.";
    tiers.push({ daysBeforeCheckIn: days, refundPercentage: refund });
  }
  if (new Set(tiers.map((t) => t.daysBeforeCheckIn)).size !== tiers.length) return "Each tier needs a different number of days.";
  return tiers;
}

/** HTL-09 check-in/out times and HTL-10 cancellation tiers. */
export function PolicyForm({ hotelId, policy }: { hotelId: string; policy?: HotelPolicy }) {
  const { busy, error, success, run, setError } = useAction();
  const [checkIn, setCheckIn] = useState(policy?.checkInTime ?? "14:00");
  const [checkOut, setCheckOut] = useState(policy?.checkOutTime ?? "11:00");
  const [rows, setRows] = useState<Row[]>(
    (policy?.cancellationTiers ?? []).map((t) => ({ days: String(t.daysBeforeCheckIn), refund: String(t.refundPercentage) })),
  );

  const update = (index: number, change: Partial<Row>) => setRows((all) => all.map((r, i) => (i === index ? { ...r, ...change } : r)));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const tiers = check(checkIn, checkOut, rows);
    if (typeof tiers === "string") return setError(tiers);
    const saved = await run(
      () => api(`/hotels/${hotelId}/policies`, { method: "PUT", body: { checkInTime: checkIn, checkOutTime: checkOut, cancellationTiers: tiers } }),
      "Policies saved. New bookings use them from now on.",
    );
    if (saved) setRows([...tiers].sort((a, b) => b.daysBeforeCheckIn - a.daysBeforeCheckIn).map((t) => ({ days: String(t.daysBeforeCheckIn), refund: String(t.refundPercentage) })));
  }

  return (
    <form onSubmit={submit} className={`${ui.card} flex flex-col gap-4`} aria-labelledby="policy-title">
      <div>
        <h2 id="policy-title" className={ui.subtitle}>Policies</h2>
        <p className={ui.muted}>Shown on your hotel page and before payment.</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className={ui.label}>Check-in from<input type="time" required value={checkIn} onChange={(e) => setCheckIn(e.target.value)} className={ui.input} /></label>
        <label className={ui.label}>Check-out until<input type="time" required value={checkOut} onChange={(e) => setCheckOut(e.target.value)} className={ui.input} /></label>
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-semibold text-slate-700">Cancellation tiers</legend>
        <p className={ui.muted}>A guest who cancels at least the given number of days before check-in gets that refund. The tier with the highest matching threshold applies.</p>
        {rows.length === 0 && <p className="text-sm text-amber-800">No tiers: cancellations get no refund.</p>}
        {rows.map((row, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
            <label className={ui.label}>Days before<input type="number" min={0} step={1} required value={row.days} onChange={(e) => update(i, { days: e.target.value })} className={ui.input} /></label>
            <label className={ui.label}>Refund %<input type="number" min={0} max={100} step={1} required value={row.refund} onChange={(e) => update(i, { refund: e.target.value })} className={ui.input} /></label>
            <button type="button" onClick={() => setRows((all) => all.filter((_, j) => j !== i))} className={ui.secondary} aria-label={`Remove tier ${i + 1}`}>Remove</button>
          </div>
        ))}
        <div><button type="button" onClick={() => setRows((all) => [...all, { days: "", refund: "" }])} className={ui.secondary}>Add tier</button></div>
      </fieldset>
      <Status error={error} success={success} />
      <div><button type="submit" disabled={busy} className={ui.button}>{busy ? "Saving…" : "Save policies"}</button></div>
    </form>
  );
}
