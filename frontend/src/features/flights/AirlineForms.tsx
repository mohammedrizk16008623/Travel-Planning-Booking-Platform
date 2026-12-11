"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { errorMessage } from "@/features/platform/errors";
import type { AirlineProfile } from "./types";
import { formApi } from "./form-api";
import { flightUi as ui } from "./ui";

function airlineData(form: HTMLFormElement) {
  const data = new FormData(form);
  data.set("code", String(data.get("code") ?? "").trim().toUpperCase());
  const logo = data.get("logo");
  if (logo instanceof File && logo.size === 0) data.delete("logo");
  if (logo instanceof File && logo.size > 5 * 1024 * 1024) throw new Error("The logo must be 5 MB or smaller.");
  return data;
}

export function AirlineCreateForm() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage(""); const form = event.currentTarget;
    try {
      const airline = await formApi<AirlineProfile>("/airlines", "POST", airlineData(form));
      form.reset();
      setMessage(`${airline.name} was created. You can now assign its moderator from the Moderators section.`);
    } catch (error) { setMessage(errorMessage(error)); setBusy(false); }
  }
  return <form onSubmit={submit} className={ui.sheet}>
    <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_8rem]">
      <label className={ui.label}>Airline name<input name="name" required minLength={2} maxLength={100} className={ui.input} /></label>
      <label className={ui.label}>IATA code<input name="code" required minLength={2} maxLength={3} className={`${ui.input} uppercase`} /></label>
    </div>
    <label className={ui.label}>Logo <span className="normal-case tracking-normal text-navy/45">(PNG or JPEG, up to 5 MB)</span><input name="logo" type="file" accept="image/png,image/jpeg" className={ui.file} /></label>
    {message && <p role="status" className={message.includes("was created") ? ui.success : ui.error}>{message}</p>}
    <div className={ui.actions}><button disabled={busy} className="btn-slant" type="submit"><span>{busy ? "Creating…" : "Create airline"}</span></button></div>
  </form>;
}

export function AirlineProfileForm({ airline }: { airline: AirlineProfile }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      await formApi(`/airlines/${airline.id}`, "PATCH", airlineData(event.currentTarget));
      setMessage("Airline profile updated."); router.refresh();
    } catch (error) { setMessage(errorMessage(error)); } finally { setBusy(false); }
  }
  return <form onSubmit={submit} className={ui.sheet}>
    <div className="flex items-start justify-between gap-4">
      <div><p className={ui.eyebrow}>Your airline</p><h2 className={ui.subtitle}>Airline profile</h2></div>
      {airline.logoUrl && /* eslint-disable-next-line @next/next/no-img-element -- the logo is served by the backend */
        <img src={airline.logoUrl} alt={`${airline.name} logo`} className="size-14 shrink-0 border-[1.5px] border-navy bg-cream-light object-contain p-1" />}
    </div>
    <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_8rem]">
      <label className={ui.label}>Name<input name="name" defaultValue={airline.name} required className={ui.input} /></label>
      <label className={ui.label}>IATA code<input name="code" defaultValue={airline.code} required className={`${ui.input} uppercase`} /></label>
    </div>
    <label className={ui.label}>{airline.logoUrl ? "Replace logo" : "Logo"} <span className="normal-case tracking-normal text-navy/45">(PNG or JPEG, up to 5 MB)</span><input name="logo" type="file" accept="image/png,image/jpeg" className={ui.file} /></label>
    {message && <p role="status" className={message.includes("updated") ? ui.success : ui.error}>{message}</p>}
    <div className={ui.actions}><button disabled={busy} className="btn-slant" type="submit"><span>{busy ? "Saving…" : "Save profile"}</span></button></div>
  </form>;
}


