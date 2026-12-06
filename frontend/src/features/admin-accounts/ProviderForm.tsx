"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { ui } from "@/features/platform/ui";
import { ConfirmDialog } from "./ConfirmDialog";

type ProviderChange = { type: "hotel" | "airline"; id: string; action: "deactivate" | "reactivate" };

export function ProviderForm({ initialId = "", initialType = "hotel" }: { initialId?: string; initialType?: "hotel" | "airline" }) {
  const [selection, setSelection] = useState<ProviderChange | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [idError, setIdError] = useState("");
  const [result, setResult] = useState<{ message: string; provider: { name: string; isActive: boolean } } | null>(null);

  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const id = String(values.get("id") ?? "").trim();
    setError(""); setResult(null); setIdError("");
    if (!/^[a-f\d]{24}$/i.test(id)) {
      setIdError("Enter the provider's 24-character ID.");
      (form.elements.namedItem("id") as HTMLInputElement).focus();
      return;
    }
    setSelection({ type: values.get("type") === "airline" ? "airline" : "hotel", id, action: values.get("action") === "reactivate" ? "reactivate" : "deactivate" });
  }

  async function apply() {
    if (!selection || busy) return;
    setBusy(true); setError("");
    try {
      const response = await api<{ message: string; provider: { name: string; isActive: boolean } }>(`/admin/providers/${selection.type}/${selection.id}/${selection.action}`, { method: "PATCH" });
      setResult(response);
      setSelection(null);
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  }

  return <div className="max-w-2xl space-y-5">
    {result && <div role="status" className={ui.success}><p className="font-semibold">{result.message}</p><p className="mt-1">{result.provider.name} is now {result.provider.isActive ? "active and available for booking" : "deactivated"}.</p></div>}
    <form className={`${ui.card} space-y-5`} noValidate onSubmit={prepare}>
      <fieldset className="space-y-5" disabled={busy}>
        <legend className="sr-only">Provider availability</legend>
        <div><label className={ui.label} htmlFor="provider-type">Provider type</label><select id="provider-type" name="type" className={ui.input} defaultValue={initialType}><option value="hotel">Hotel</option><option value="airline">Airline</option></select></div>
        <div><label className={ui.label} htmlFor="provider-id">Provider ID</label><input id="provider-id" name="id" className={`${ui.input} font-mono`} defaultValue={initialId} required maxLength={24} aria-invalid={Boolean(idError)} aria-describedby={idError ? "provider-id-error provider-id-help" : "provider-id-help"} /><p className={`${ui.muted} mt-2`} id="provider-id-help">Use the hotel or airline ID shown in the provider record or a platform booking.</p>{idError && <p id="provider-id-error" className="mt-1 text-sm text-red-700">{idError}</p>}</div>
        <div><label className={ui.label} htmlFor="provider-action">Action</label><select id="provider-action" name="action" className={ui.input}><option value="deactivate">Deactivate provider</option><option value="reactivate">Reactivate provider</option></select></div>
      </fieldset>
      <p className={ui.muted}>Deactivation hides the provider from search and stops new bookings. Existing confirmed bookings remain valid. The provider and affected travellers are notified.</p>
      <button className={ui.button} disabled={busy}>Review change</button>
    </form>
    {selection && <ConfirmDialog title={selection.action === "deactivate" ? "Deactivate provider" : "Reactivate provider"} confirmLabel={selection.action === "deactivate" ? "Deactivate" : "Reactivate"} busy={busy} onConfirm={apply} onCancel={() => { setSelection(null); setError(""); }}>
      <p>{selection.type === "hotel" ? "Hotel" : "Airline"} ID: <span className="break-all font-mono">{selection.id}</span></p>
      <p>{selection.action === "deactivate" ? "This provider will no longer appear in search or accept bookings. Confirmed bookings stay valid. This does not suspend its moderator's account." : "This provider will become available in search and can accept bookings again. Its moderator's account status is unchanged."}</p>
      {error && <p role="alert" className={ui.error}>{error}</p>}
    </ConfirmDialog>}
  </div>;
}
