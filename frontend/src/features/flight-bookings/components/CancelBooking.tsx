"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";

import { money } from "../format";
import type { CancellationPreview, FlightBookingDetail } from "../types";
import { ui } from "../ui";
import { ConfirmDialog } from "./parts";
import "./poster2d.css";

/**
 * FLT-26: shows the refund the airline's tiers give right now
 * (GET .../cancellation-preview), asks to confirm (GEN-03), then cancels
 * (POST .../cancel). The backend recomputes the refund at the moment of
 * cancelling and refuses once the flight has departed.
 */
export function CancelBooking({ bookingId }: { bookingId: string }) {
  const router = useRouter();
  const [preview, setPreview] = useState<CancellationPreview | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const path = `/flight-bookings/${encodeURIComponent(bookingId)}`;

  async function loadPreview() {
    setLoading(true);
    setError(null);
    try {
      const data = await api<CancellationPreview>(`${path}/cancellation-preview`);
      setPreview(data);
      setDialogError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }

  async function cancel() {
    setBusy(true);
    setDialogError(null);
    try {
      await api<FlightBookingDetail>(`${path}/cancel`, { method: "POST" });
      setConfirmOpen(false);
      setPreview(null);
      router.refresh();
    } catch (cause) {
      setDialogError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const retained = preview ? Math.max(0, preview.totalPaid - preview.refundAmount) : 0;
  const message = preview
    ? preview.refundAmount > 0
      ? `You will get ${money(preview.refundAmount, preview.currency)} back (${preview.refundPercentage}% of the ${money(preview.totalPaid, preview.currency)} paid), to the card you paid with. All seats on the booking are released. This cannot be undone.`
      : `No refund applies this close to departure: the ${money(preview.totalPaid, preview.currency)} paid is kept by the airline. All seats on the booking are released. This cannot be undone.`
    : "";

  return (
    <section className="caution-desk" aria-labelledby="cancel-title">
      <div aria-hidden className="ribbon-caution border-b-[1.5px] border-navy" />
      <div className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 id="cancel-title" className={ui.subtitle}>
              Cancel this booking
            </h2>
            <p className={ui.muted}>Check the exact refund from the airline&apos;s tiers before you decide. Nothing changes until you confirm.</p>
          </div>
          <Image src="/art/flights/cancel-seal.webp" alt="" width={516} height={520} className="size-16 shrink-0 sm:size-20" />
        </div>

        {error && <p role="alert" className={ui.error}>{error}</p>}

        {preview ? (
          <div className="space-y-4 border-t-[1.5px] border-dashed border-navy/40 pt-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-xs font-bold text-navy/70">Refund right now</span>
              <span className="font-display text-2xl font-extrabold italic tabular-nums text-navy">
                {money(preview.refundAmount, preview.currency)}
              </span>
            </div>

            <div>
              <div className="h-3 w-full border-[1.5px] border-navy bg-cream" aria-hidden>
                <div
                  className={preview.refundPercentage > 0 ? "h-full bg-magenta transition-[width] duration-300" : "h-full bg-navy/20"}
                  style={{ width: `${preview.refundPercentage}%` }}
                />
              </div>
              <div className="mt-1.5 flex justify-between text-xs tabular-nums text-navy/75">
                <span>Refund: {preview.refundPercentage}%</span>
                <span>Retained: {money(retained, preview.currency)}</span>
              </div>
            </div>

            <dl className="space-y-1.5 border-y border-navy/15 py-2.5 text-xs tabular-nums text-navy">
              <div className="flex justify-between gap-2">
                <dt className="text-navy/70">Total paid</dt>
                <dd className="font-semibold">{money(preview.totalPaid, preview.currency)}</dd>
              </div>
              {preview.segments.map((seg) => (
                <div key={seg.flightNumber} className="flex justify-between gap-2">
                  <dt className="text-navy/70">
                    {seg.flightNumber} ({Math.max(0, Math.floor(seg.hoursBeforeDeparture / 24))}d left)
                  </dt>
                  <dd className="font-semibold">
                    {seg.refundPercentage}% ({money(seg.refundAmount, preview.currency)})
                  </dd>
                </div>
              ))}
            </dl>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button type="button" className={ui.link} onClick={() => setPreview(null)} disabled={busy}>
                Keep booking
              </button>
              <button type="button" className={ui.danger} onClick={() => setConfirmOpen(true)} disabled={busy}>
                Cancel booking
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className={ui.secondary} onClick={loadPreview} disabled={loading}>
            {loading ? "Checking the refund…" : "See refund and cancel"}
          </button>
        )}

        <ConfirmDialog
          open={confirmOpen && preview !== null}
          title="Cancel the whole booking?"
          message={message}
          confirmLabel="Cancel booking"
          busy={busy}
          error={dialogError}
          onConfirm={cancel}
          onCancel={() => setConfirmOpen(false)}
        />
      </div>
    </section>
  );
}
