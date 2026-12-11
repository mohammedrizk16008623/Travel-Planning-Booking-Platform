"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";

import { plural } from "../format";
import { ui } from "../ui";
import { ConfirmDialog } from "../components/parts";

type Tier = { daysBeforeDeparture: number; refundPercentage: number };
type Row = { key: number; days: string; percent: string };

let nextKey = 1;
const row = (tier?: Tier): Row => ({ key: nextKey++, days: tier ? String(tier.daysBeforeDeparture) : "", percent: tier ? String(tier.refundPercentage) : "" });

/**
 * FLT-09: the airline's refund tiers (PUT /api/airlines/:id/cancellation-policy).
 * Each tier is a whole number of days before departure (unique, 0 or more)
 * and a refund of 0 to 100%. At cancellation the highest threshold not above
 * the days left applies; below every threshold there is no refund. New
 * bookings take a copy of the tiers; existing bookings keep theirs.
 */
export function PolicyForm({ airlineId, tiers }: { airlineId: string; tiers: Tier[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(() => (tiers.length ? tiers.map(row) : [row({ daysBeforeDeparture: 7, refundPercentage: 100 }), row({ daysBeforeDeparture: 1, refundPercentage: 50 })]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const parsed = rows.map((r) => ({ days: Number(r.days), percent: Number(r.percent), blank: r.days.trim() === "" || r.percent.trim() === "" }));
  const problems: string[] = [];
  parsed.forEach((p, i) => {
    if (p.blank) problems.push(`Tier ${i + 1}: fill in both numbers.`);
    else if (!Number.isInteger(p.days) || p.days < 0) problems.push(`Tier ${i + 1}: days must be a whole number, 0 or more.`);
    else if (!(p.percent >= 0 && p.percent <= 100)) problems.push(`Tier ${i + 1}: the refund must be between 0 and 100%.`);
  });
  const days = parsed.filter((p) => !p.blank).map((p) => p.days);
  if (new Set(days).size !== days.length) problems.push("Each tier needs a different number of days.");

  const sorted = parsed
    .filter((p) => !p.blank && Number.isInteger(p.days) && p.days >= 0)
    .sort((a, b) => b.days - a.days);

  function edit(key: number, patch: Partial<Row>) {
    setSaved(false);
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  async function save(clear = false) {
    if ((!clear && problems.length) || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/airlines/${encodeURIComponent(airlineId)}/cancellation-policy`, {
        method: "PUT",
        body: { tiers: clear ? [] : sorted.map((p) => ({ daysBeforeDeparture: p.days, refundPercentage: p.percent })) },
      });
      if (clear) setRows([]);
      setSaved(true);
      setConfirmClear(false);
      router.refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <form
        className="panel space-y-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (rows.length === 0) setConfirmClear(true);
          else void save();
        }}
      >
        <h2 className={ui.subtitle}>Refund tiers</h2>
        <p className={ui.muted}>Add a tier for each point where the refund changes.</p>
        <ul className="space-y-3">
          {rows.map((r, i) => (
            <li key={r.key} className="grid grid-cols-[1fr_1fr_auto] items-end gap-3">
              <label>
                <span className={ui.label}>Days before</span>
                <input className={ui.input} inputMode="numeric" aria-label={`Tier ${i + 1} days before departure`} value={r.days} disabled={busy} onChange={(e) => edit(r.key, { days: e.target.value.replace(/[^0-9]/g, "") })} />
              </label>
              <label>
                <span className={ui.label}>Refund %</span>
                <input className={ui.input} inputMode="decimal" aria-label={`Tier ${i + 1} refund percentage`} value={r.percent} disabled={busy} onChange={(e) => edit(r.key, { percent: e.target.value.replace(/[^0-9.]/g, "") })} />
              </label>
              <button type="button" className={`${ui.link} mb-3`} disabled={busy} onClick={() => { setSaved(false); setRows((list) => list.filter((x) => x.key !== r.key)); }}>
                Remove
              </button>
            </li>
          ))}
        </ul>
        {rows.length === 0 && <p className={ui.note}>No tiers: saving clears the policy, and cancelled bookings get no refund.</p>}
        <button type="button" className={ui.secondary} disabled={busy || rows.length >= 10} onClick={() => { setSaved(false); setRows((list) => [...list, row()]); }}>
          Add a tier
        </button>
        {problems.length > 0 && rows.length > 0 && (
          <ul className="space-y-1 text-sm font-semibold text-magenta-deep">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        {error && <p role="alert" className={ui.error}>{error}</p>}
        {saved && <p role="status" className={ui.success}>Saved. New bookings use these tiers; existing bookings keep the ones they were sold with.</p>}
        <div className="flex justify-end">
          <button type="submit" className={ui.primary} disabled={busy || (rows.length > 0 && problems.length > 0)}>
            <span>{busy ? "Saving…" : "Save policy"}</span>
          </button>
        </div>
      </form>

      <aside className="panel space-y-3 p-5" aria-label="What passengers see">
        <p className={ui.label}>What passengers get back</p>
        {sorted.length === 0 ? (
          <p className="text-sm text-navy">No refund at any time.</p>
        ) : (
          <ul className="space-y-2 text-sm text-navy">
            {sorted.map((p, i) => (
              <li key={p.days} className="flex justify-between gap-3 border-b border-navy/15 pb-2">
                <span>{i === 0 ? `${plural(p.days, "day")} or more before` : `${plural(p.days, "day")} to ${plural(sorted[i - 1].days, "day")} before`}</span>
                <strong className="font-display italic">{p.percent}%</strong>
              </li>
            ))}
            {sorted[sorted.length - 1].days > 0 && (
              <li className="flex justify-between gap-3">
                <span>Less than {plural(sorted[sorted.length - 1].days, "day")} before</span>
                <strong className="font-display italic">0%</strong>
              </li>
            )}
          </ul>
        )}
        <p className="text-xs text-navy/60">Days are counted from the departure time. A flight you cancel is always refunded in full.</p>
      </aside>

      <ConfirmDialog
        open={confirmClear}
        title="Clear the cancellation policy?"
        message="With no tiers, passengers who cancel get no refund. Bookings already made keep their tiers."
        confirmLabel="Clear policy"
        busy={busy}
        error={error}
        onConfirm={() => void save(true)}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
}
