"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";

import { money } from "../format";
import type { FlightCancelled } from "../types";
import { ui } from "../ui";
import { ConfirmDialog } from "../components/parts";

/**
 * FLT-06: cancel a scheduled flight (POST /api/flights/:id/cancel). Every
 * confirmed booking on it is cancelled with a 100% refund, holds are
 * released and each passenger is notified with the reason. Asks first (GEN-03).
 */
export function CancelFlight({ flightId, flightNumber, compact = false }: { flightId: string; flightNumber: string; compact?: boolean }) {
  const router = useRouter();
  const reasonId = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<FlightCancelled | null>(null);

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      const result = await api<FlightCancelled>(`/flights/${encodeURIComponent(flightId)}/cancel`, {
        method: "POST",
        body: reason.trim() ? { reason: reason.trim() } : {},
      });
      setDone(result);
      setOpen(false);
      router.refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <p role="status" className={ui.success}>
        {done.flightNumber} cancelled. {done.cancelledBookings} booking{done.cancelledBookings === 1 ? "" : "s"} cancelled with a full refund
        {done.refundTotal > 0 ? ` (${money(done.refundTotal, done.currency)})` : ""}, {done.releasedHolds} hold{done.releasedHolds === 1 ? "" : "s"} released. Passengers were notified.
      </p>
    );
  }

  return (
    <div className={compact ? "" : "space-y-3"}>
      {!compact && (
        <label className="block" htmlFor={reasonId}>
          <span className={ui.label}>Reason shown to passengers (optional)</span>
          <textarea id={reasonId} className={`${ui.input} min-h-20`} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: aircraft maintenance" />
        </label>
      )}
      <button type="button" className={compact ? ui.link : ui.danger} onClick={() => { setError(null); setOpen(true); }}>
        Cancel flight
      </button>
      <ConfirmDialog
        open={open}
        title={`Cancel ${flightNumber}?`}
        message={`Every confirmed booking on ${flightNumber} is cancelled and refunded in full, seats on hold are released, and each passenger is notified${reason.trim() ? " with your reason" : ""}. The flight leaves search. This cannot be undone.`}
        confirmLabel="Cancel the flight"
        busy={busy}
        error={error}
        onConfirm={cancel}
        onCancel={() => setOpen(false)}
      />
    </div>
  );
}
