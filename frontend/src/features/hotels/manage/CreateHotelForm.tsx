"use client";

import Link from "next/link";
import { useState } from "react";

import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { ui } from "../ui";

import { HotelFieldsInputs, readHotelFields } from "./HotelProfileForm";

/** HTL-01: an admin creates a hotel profile; a moderator is linked to it afterwards (ACC-13). */
export function CreateHotelForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ _id: string; name: string } | null>(null);
  const [formKey, setFormKey] = useState(0);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = readHotelFields(event.currentTarget);
    if (typeof fields === "string") return setError(fields);
    setBusy(true);
    setError(null);
    try {
      setCreated(await api<{ _id: string; name: string }>("/hotels", { method: "POST", body: fields }));
      setFormKey((k) => k + 1);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {created && (
        <div role="status" className={ui.success}>
          <p className="font-semibold">{created.name} was created.</p>
          <p className="mt-1">Hotel ID: <code className="select-all border border-navy/30 bg-cream-light px-1.5 py-0.5 font-mono">{created._id}</code></p>
          <p className="mt-1">Use this ID when you create its hotel moderator account. The moderator then adds rooms, dates, photos and policies.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/admin/moderators" className={ui.secondary}>Create its moderator</Link>
            <Link href={`/hotels/${created._id}`} className={ui.secondary}>View hotel page</Link>
          </div>
        </div>
      )}
      <form key={formKey} onSubmit={submit} className={`${ui.card} flex flex-col gap-4`} aria-label="New hotel">
        <HotelFieldsInputs />
        <p className={ui.muted}>Photos are added by the hotel&apos;s moderator after the hotel is created.</p>
        {error && <p role="alert" className={ui.error}>{error}</p>}
        <div><button type="submit" disabled={busy} className={ui.primary}><span>{busy ? "Creating…" : "Create hotel"}</span></button></div>
      </form>
    </div>
  );
}
