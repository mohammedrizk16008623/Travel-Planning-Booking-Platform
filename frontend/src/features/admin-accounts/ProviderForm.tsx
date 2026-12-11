"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { ConfirmDialog } from "./ConfirmDialog";
import { ui } from "./ui";

type ProviderType = "hotel" | "airline";
type ProviderChange = {
  type: ProviderType;
  id: string;
  action: "deactivate" | "reactivate";
};
type ProviderResult = {
  message: string;
  provider: { name: string; isActive: boolean };
};

export function ProviderForm({
  initialId = "",
  initialType = "hotel",
}: {
  initialId?: string;
  initialType?: ProviderType;
}) {
  const router = useRouter();
  const [selection, setSelection] = useState<ProviderChange | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [idError, setIdError] = useState("");
  const [result, setResult] = useState<ProviderResult | null>(null);

  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const id = String(values.get("id") ?? "").trim();

    setError("");
    setIdError("");
    setResult(null);

    if (!/^[a-f\d]{24}$/i.test(id)) {
      setIdError("Enter the provider’s 24-character ID.");
      const field = form.elements.namedItem("id");
      if (field instanceof HTMLInputElement) field.focus();
      return;
    }

    setSelection({
      id,
      type: values.get("type") === "airline" ? "airline" : "hotel",
      action: values.get("action") === "reactivate" ? "reactivate" : "deactivate",
    });
  }

  async function apply() {
    if (!selection || busy) return;
    const { type, id, action } = selection;
    setBusy(true);
    setError("");

    try {
      const response = await api<ProviderResult>(`/admin/providers/${type}/${id}/${action}`, {
        method: "PATCH",
      });
      setResult(response);
      setSelection(null);
      router.refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-5">
      {result && (
        <div role="status" className={ui.success}>
          <p className="font-semibold">{result.message}</p>
          <p>{result.provider.name} is {result.provider.isActive ? "active" : "deactivated"}.</p>
        </div>
      )}
      <form className={`${ui.card} space-y-5`} noValidate onSubmit={prepare}>
        <fieldset className="min-w-0 space-y-5" disabled={busy}>
          <legend className="sr-only">Provider availability</legend>
          <div>
            <label className={ui.label} htmlFor="provider-type">Provider type</label>
            <select id="provider-type" name="type" className={ui.input} defaultValue={initialType}>
              <option value="hotel">Hotel</option>
              <option value="airline">Airline</option>
            </select>
          </div>
          <div>
            <label className={ui.label} htmlFor="provider-id">Provider ID</label>
            <input id="provider-id" name="id" className={`${ui.input} font-mono`}
              defaultValue={initialId} required maxLength={24} aria-invalid={Boolean(idError)}
              aria-describedby={idError ? "provider-id-error provider-id-help" : "provider-id-help"} />
            <p className={`${ui.muted} mt-2`} id="provider-id-help">
              Use the ID from the provider record or a platform booking.
            </p>
            {idError && <p id="provider-id-error" className={ui.error}>{idError}</p>}
          </div>
          <div>
            <label className={ui.label} htmlFor="provider-action">Action</label>
            <select id="provider-action" name="action" className={ui.input}>
              <option value="deactivate">Deactivate provider</option>
              <option value="reactivate">Reactivate provider</option>
            </select>
          </div>
        </fieldset>
        <button className={ui.button} disabled={busy}>Review change</button>
      </form>
      {selection && (
        <ConfirmDialog
          title={selection.action === "deactivate" ? "Deactivate provider" : "Reactivate provider"}
          confirmLabel={selection.action === "deactivate" ? "Deactivate" : "Reactivate"}
          busy={busy}
          onConfirm={apply}
          onCancel={() => { setSelection(null); setError(""); }}
        >
          <p>{selection.type === "hotel" ? "Hotel" : "Airline"} ID: <span className="break-all font-mono">{selection.id}</span></p>
          <p>
            {selection.action === "deactivate"
              ? "This hides the provider from search and stops new bookings. Existing confirmed bookings remain valid."
              : "This allows the provider to appear in search and take new bookings again."}
          </p>
          {error && <p role="alert" className={ui.error}>{error}</p>}
        </ConfirmDialog>
      )}
    </div>
  );
}