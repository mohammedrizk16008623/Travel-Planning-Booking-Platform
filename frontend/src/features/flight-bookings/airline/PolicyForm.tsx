"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";

import { plural } from "../format";
import { ui } from "../ui";
import { ConfirmDialog } from "../components/parts";
import "../components/poster2d.css";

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
    .filter((p) => !p.blank && Number.isInteger(p.days) && p.days >= 0 && p.percent >= 0 && p.percent <= 100)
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
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <form
        className="panel space-y-5 p-5 sm:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (rows.length === 0) setConfirmClear(true);
          else void save();
        }}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b-[1.5px] border-navy/20 pb-3">
          <h2 className={ui.subtitle}>Refund tiers</h2>
          <p className="text-xs font-semibold tabular-nums text-navy/65">{rows.length} of 10 tiers</p>
        </div>
        <p className={ui.muted}>Add a threshold for each point where the passenger&apos;s refund percentage changes before departure.</p>

        <ul className="space-y-3">
          {rows.map((r, i) => (
            <li key={r.key} className="grid grid-cols-[1fr_1fr_auto] items-end gap-3 border-b border-navy/15 pb-3 last:border-b-0 last:pb-0">
              <label>
                <span className="block text-xs font-bold text-navy/75">Days before departure</span>
                <input
                  className={ui.input}
                  inputMode="numeric"
                  aria-label={`Tier ${i + 1} days before departure`}
                  value={r.days}
                  disabled={busy}
                  onChange={(e) => edit(r.key, { days: e.target.value.replace(/[^0-9]/g, "") })}
                />
              </label>
              <label>
                <span className="block text-xs font-bold text-navy/75">Refund %</span>
                <input
                  className={ui.input}
                  inputMode="decimal"
                  aria-label={`Tier ${i + 1} refund percentage`}
                  value={r.percent}
                  disabled={busy}
                  onChange={(e) => edit(r.key, { percent: e.target.value.replace(/[^0-9.]/g, "") })}
                />
              </label>
              <button
                type="button"
                className={`${ui.link} mb-3`}
                disabled={busy}
                onClick={() => {
                  setSaved(false);
                  setRows((list) => list.filter((x) => x.key !== r.key));
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>

        {rows.length === 0 && <p className={ui.note}>No tiers: saving clears the policy, and cancelled bookings get no refund.</p>}

        <button
          type="button"
          className={ui.secondary}
          disabled={busy || rows.length >= 10}
          onClick={() => {
            setSaved(false);
            setRows((list) => [...list, row()]);
          }}
        >
          Add a tier
        </button>

        {problems.length > 0 && rows.length > 0 && (
          <ul className="space-y-1 border-[1.5px] border-magenta bg-magenta/10 p-3 text-sm font-semibold text-magenta-deep">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        {error && <p role="alert" className={ui.error}>{error}</p>}
        {saved && <p role="status" className={ui.success}>Saved. New bookings use these tiers; existing bookings keep the ones they were sold with.</p>}

        <div className="flex justify-end border-t-[1.5px] border-navy/20 pt-4">
          <button type="submit" className={ui.primary} disabled={busy || (rows.length > 0 && problems.length > 0)}>
            <span>{busy ? "Saving…" : "Save policy"}</span>
          </button>
        </div>
      </form>

      <aside className="dossier-sheet" aria-label="What passengers see">
        <div aria-hidden className="ribbon-tarmac border-b-[1.5px] border-navy" />
        <div className="space-y-4 p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-lg font-extrabold italic tracking-[-0.02em] text-navy">
              Live refund curve
            </h2>
            <Image src="/art/flights/cancel-seal.webp" alt="" width={516} height={520} className="size-14 shrink-0" />
          </div>

          <RefundCurve tiers={sorted} />

          {sorted.length === 0 ? (
            <p className="text-sm text-navy">No refund at any time before departure.</p>
          ) : (
            <ul className="space-y-2 text-sm text-navy">
              {sorted.map((p, i) => (
                <li key={p.days} className="flex justify-between gap-3 border-b border-navy/15 pb-2">
                  <span>{i === 0 ? `${plural(p.days, "day")} or more before` : `${plural(p.days, "day")} to ${plural(sorted[i - 1].days, "day")} before`}</span>
                  <strong className="font-display font-extrabold italic tabular-nums">{p.percent}%</strong>
                </li>
              ))}
              {sorted[sorted.length - 1].days > 0 && (
                <li className="flex justify-between gap-3 text-navy/70">
                  <span>Less than {plural(sorted[sorted.length - 1].days, "day")} before</span>
                  <strong className="font-display font-extrabold italic tabular-nums">0%</strong>
                </li>
              )}
            </ul>
          )}
          <p className="text-xs leading-5 text-navy/65">
            Days are counted from the departure time. A flight you cancel is always refunded 100%.
          </p>
        </div>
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

/** Hand-inked stepped SVG diagram plotting refund % against days remaining before departure. */
function RefundCurve({ tiers }: { tiers: { days: number; percent: number }[] }) {
  const W = 300;
  const H = 128;
  const padL = 32;
  const padR = 14;
  const padT = 14;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxDay = Math.max(14, ...(tiers.map((t) => t.days + 4)));
  const xFor = (d: number) => padL + ((maxDay - Math.min(d, maxDay)) / maxDay) * plotW;
  const yFor = (pct: number) => padT + ((100 - pct) / 100) * plotH;

  // Build stepped path left (maxDay) -> right (0 = departure)
  const asc = [...tiers].sort((a, b) => b.days - a.days);
  const pts: [number, number][] = [];
  if (asc.length === 0) {
    pts.push([xFor(maxDay), yFor(0)], [xFor(0), yFor(0)]);
  } else {
    pts.push([xFor(maxDay), yFor(asc[0].percent)]);
    asc.forEach((t, idx) => {
      const next = asc[idx + 1];
      const dropX = xFor(t.days);
      pts.push([dropX, yFor(t.percent)]);
      const nextPct = next ? next.percent : t.days === 0 ? t.percent : 0;
      pts.push([dropX, yFor(nextPct)]);
    });
    const last = asc[asc.length - 1];
    pts.push([xFor(0), yFor(last.days === 0 ? last.percent : 0)]);
  }

  const lineD = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const areaD = `${lineD} L${xFor(0).toFixed(1)} ${yFor(0).toFixed(1)} L${xFor(maxDay).toFixed(1)} ${yFor(0).toFixed(1)} Z`;

  return (
    <div className="border-[1.5px] border-navy bg-cream p-2.5">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Stepped refund percentage timeline before departure">
        {/* Horizontal gridlines */}
        {[0, 50, 100].map((v) => (
          <g key={v}>
            <line
              x1={padL}
              y1={yFor(v)}
              x2={W - padR}
              y2={yFor(v)}
              stroke="var(--color-navy)"
              strokeOpacity={v === 0 ? 0.5 : 0.16}
              strokeDasharray={v === 0 ? undefined : "3 3"}
              strokeWidth={v === 0 ? 1.4 : 1}
            />
            <text x={padL - 5} y={yFor(v) + 3.5} textAnchor="end" fontSize="9" fontWeight="700" fill="var(--color-navy)" opacity="0.65">
              {v}%
            </text>
          </g>
        ))}

        {/* Shaded sky-blue fill under stepped curve */}
        <path d={areaD} fill="var(--color-sky)" fillOpacity="0.22" />

        {/* Crisp stepped navy ink curve */}
        <path d={lineD} fill="none" stroke="var(--color-navy)" strokeWidth="2.4" strokeLinejoin="miter" />

        {/* Magenta dots at each configured threshold */}
        {asc.map((t) => (
          <g key={t.days}>
            <circle cx={xFor(t.days)} cy={yFor(t.percent)} r="4" fill="var(--color-magenta)" stroke="var(--color-navy)" strokeWidth="1.4" />
          </g>
        ))}

        {/* X axis labels */}
        <text x={padL} y={H - 6} textAnchor="start" fontSize="9" fontWeight="700" fill="var(--color-navy)" opacity="0.65">
          {maxDay}d+ out
        </text>
        <text x={W - padR} y={H - 6} textAnchor="end" fontSize="9" fontWeight="700" fill="var(--color-navy)" opacity="0.8">
          Departure (0d)
        </text>
      </svg>
    </div>
  );
}
