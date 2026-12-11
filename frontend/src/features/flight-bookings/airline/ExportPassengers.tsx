"use client";

import { useState } from "react";

import { errorMessage } from "@/features/platform/errors";

import { downloadFile } from "../download";
import { ui } from "../ui";

/** FLT-29: every ticketed passenger on the flight as CSV (GET /api/flights/:id/passengers/export). */
export function ExportPassengers({ flightId, flightNumber }: { flightId: string; flightNumber: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <button
        type="button"
        className={ui.button}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await downloadFile(`/flights/${encodeURIComponent(flightId)}/passengers/export`, `passengers-${flightNumber}.csv`);
          } catch (cause) {
            setError(errorMessage(cause));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Exporting…" : "Export passengers (CSV)"}
      </button>
      {error && <p role="alert" className={ui.error}>{error}</p>}
    </div>
  );
}
