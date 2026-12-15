"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import "@/features/platform/stack-table.css";
import { ConfirmDialog } from "./ConfirmDialog";
import type { Provider } from "./types";
import { ui } from "./ui";

/** ACC-15: every hotel and airline, with one button to change its availability. */
export function ProvidersTable({ providers }: { providers: Provider[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Provider | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function apply() {
    if (!selected || busy) return;
    const action = selected.isActive ? "deactivate" : "reactivate";
    setBusy(true);
    setError("");
    try {
      await api(`/admin/providers/${selected.type}/${selected.id}/${action}`, { method: "PATCH" });
      setMessage(`${selected.name} was ${action}d. Its moderator and affected travellers were notified.`);
      setSelected(null);
      router.refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {message && <p role="status" className={ui.success}>{message}</p>}
      <div className="min-w-0 overflow-x-auto border border-navy/20 bg-cream-light">
        <table className={`${ui.table} stack-table`}>
          <caption className="sr-only">Hotels and airlines</caption>
          <thead>
            <tr>
              {["Provider", "Type", "Moderator", "Availability", "Action"].map((label) => (
                <th key={label} scope="col" className={ui.th}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {providers.map((provider) => (
              <tr key={`${provider.type}:${provider.id}`}>
                <td className={ui.td} data-label="">
                  <p className="font-semibold">{provider.name}</p>
                  <p className={`${ui.muted} capitalize`}>
                    {provider.code ?? [provider.cityId, provider.countryCode].filter(Boolean).join(", ")}
                  </p>
                </td>
                <td className={ui.td} data-label="Type">{provider.type === "hotel" ? "Hotel" : "Airline"}</td>
                <td className={ui.td} data-label="Moderator">
                  {provider.moderator ? (
                    <div className="min-w-0">
                      <p>{provider.moderator.name ?? "Unnamed"}</p>
                      <p className={`${ui.muted} break-all`}>{provider.moderator.email}</p>
                    </div>
                  ) : <span className={ui.muted}>None assigned</span>}
                </td>
                <td className={ui.td} data-label="Availability">{provider.isActive ? "Active" : "Deactivated"}</td>
                <td className={ui.td} data-label="">
                  <button
                    type="button"
                    className={ui.secondary}
                    disabled={busy}
                    aria-label={`${provider.isActive ? "Deactivate" : "Reactivate"} ${provider.name}`}
                    onClick={() => { setError(""); setMessage(""); setSelected(provider); }}
                  >
                    {provider.isActive ? "Deactivate" : "Reactivate"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selected && (
        <ConfirmDialog
          title={`${selected.isActive ? "Deactivate" : "Reactivate"} ${selected.name}?`}
          confirmLabel={selected.isActive ? "Deactivate" : "Reactivate"}
          busy={busy}
          onConfirm={apply}
          onCancel={() => { setSelected(null); setError(""); }}
        >
          <p>
            {selected.isActive
              ? "It will be hidden from search and cannot take new bookings. Confirmed bookings stay valid."
              : "It will appear in search and can take bookings again."}
          </p>
          {error && <p role="alert" className={ui.error}>{error}</p>}
        </ConfirmDialog>
      )}
    </div>
  );
}
