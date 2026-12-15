"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/features/platform/client";
import type { MyAirline } from "@/features/flight-bookings/types";
import { errorMessage } from "@/features/platform/errors";
import { flightUi as ui } from "./ui";

const fields = [
  {
    name: "extraBagPrice", label: "Price per extra bag", min: 0.01, step: 0.01,
    error: "Enter a positive price with up to two decimal places.",
  },
  {
    name: "maxExtraBagsPerPassenger", label: "Most extra bags per passenger", min: 0, step: 1,
    error: "Enter a whole number from 0 to 10.",
  },
] as const;
type Field = (typeof fields)[number]["name"];
type Errors = Partial<Record<Field, string>>;

export function BaggagePolicyForm({ airlineId, policy }: { airlineId: string; policy: MyAirline["baggagePolicy"] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState("");
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const invalid: Errors = {};
    const body: Partial<Record<Field, number>> = {};
    for (const field of fields) {
      const input = form.elements.namedItem(field.name) as HTMLInputElement;
      if (!input.validity.valid) invalid[field.name] = field.error;
      body[field.name] = input.valueAsNumber;
    }
    setErrors(invalid);
    setFailure("");
    setSaved(false);
    if (Object.keys(invalid).length) {
      form.querySelector<HTMLInputElement>("input:invalid")?.focus();
      return;
    }

    setBusy(true);
    try {
      await api(`/airlines/${airlineId}/baggage-policy`, { method: "PUT", body });
      setSaved(true);
      router.refresh();
    } catch (error) {
      const message = errorMessage(error);
      // Nest names each invalid DTO property in the validation response.
      const serverErrors: Errors = {};
      for (const field of fields) {
        if (message.includes(field.name)) serverErrors[field.name] = field.error;
      }
      setErrors(serverErrors);
      if (!Object.keys(serverErrors).length) setFailure(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={ui.sheet} noValidate>
      <div>
        <p className={ui.eyebrow}>Baggage rules</p>
        <h2 className={ui.subtitle}>Extra baggage</h2>
        <p className={`${ui.muted} mt-1`}>Saving replaces the airline&apos;s price per extra bag and the most extra bags one passenger may add.</p>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        {fields.map(({ name, label, min, step }) => (
          <div key={name}>
            <label className={ui.label} htmlFor={name}>{label}</label>
            <input
              id={name} name={name} type="number" inputMode={step === 1 ? "numeric" : "decimal"}
              min={min} max={name === "maxExtraBagsPerPassenger" ? 10 : undefined} step={step}
              defaultValue={policy?.[name]} required disabled={busy} className={ui.input}
              aria-invalid={!!errors[name]} aria-describedby={errors[name] ? `${name}-error` : undefined}
              onChange={() => {
                setErrors((current) => ({ ...current, [name]: undefined }));
                setFailure("");
                setSaved(false);
              }}
            />
            {errors[name] && <p id={`${name}-error`} role="alert" className={ui.error}>{errors[name]}</p>}
          </div>
        ))}
      </div>
      {failure && <p role="alert" className={ui.error}>{failure}</p>}
      {saved && <p role="status" className={ui.success}>Baggage policy updated.</p>}
      <div className={ui.actions}>
        <button disabled={busy} className="btn-slant" type="submit"><span>{busy ? "Saving…" : "Save baggage rules"}</span></button>
      </div>
    </form>
  );
}
