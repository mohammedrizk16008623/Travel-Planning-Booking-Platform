"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";

import { downloadFile } from "../download";
import type { FlightConfirmation } from "../types";
import { ui } from "../ui";

/** FLT-23: download the PDF e-ticket (GET /api/flight-bookings/:id/e-ticket). */
export function TicketDownload({ bookingId, reference, primary = true }: { bookingId: string; reference: string; primary?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      await downloadFile(`/flight-bookings/${encodeURIComponent(bookingId)}/e-ticket`, `e-ticket-${reference}.pdf`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <button type="button" className={primary ? ui.primary : ui.button} onClick={download} disabled={busy}>
        {primary ? <span>{busy ? "Preparing…" : "Download e-ticket (PDF)"}</span> : busy ? "Preparing…" : "E-ticket (PDF)"}
      </button>
      {error && <p role="alert" className={ui.error}>{error}</p>}
    </div>
  );
}

/**
 * After payment the backend confirms the booking when Stripe tells it to,
 * which can take a few seconds. Checks the status (FLT-23) every 3 seconds
 * for a minute and reloads the page once it changes.
 */
export function AwaitConfirmation({ bookingId }: { bookingId: string }) {
  const router = useRouter();
  const [tries, setTries] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const done = tries >= 20;

  useEffect(() => {
    if (done) return;
    const id = setTimeout(async () => {
      try {
        const now = await api<FlightConfirmation>(`/flight-bookings/${encodeURIComponent(bookingId)}/confirmation`);
        if (now.status !== "Pending Payment") {
          router.refresh();
          return;
        }
        setError(null);
      } catch (cause) {
        setError(errorMessage(cause));
      }
      setTries((n) => n + 1);
    }, 3_000);
    return () => clearTimeout(id);
  }, [tries, done, bookingId, router]);

  return (
    <div className="space-y-3">
      <p role="status" className={ui.note}>
        {done ? "Still waiting for the payment to be confirmed. Check again in a moment." : "Waiting for the payment to be confirmed…"}
      </p>
      {error && <p className={ui.error}>{error}</p>}
      {done && (
        <button type="button" className={ui.button} onClick={() => setTries(0)}>
          Check again
        </button>
      )}
    </div>
  );
}
