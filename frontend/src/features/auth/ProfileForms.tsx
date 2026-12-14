"use client";
import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { api, refreshSession } from "@/features/platform/client";
import { ApiError, errorMessage } from "@/features/platform/errors";
import type { User } from "@/features/platform/types";
import { ui } from "@/features/platform/ui";
import { currencies, passwordError, phoneError } from "./validation";
import { deactivateAccount } from "./actions";

export function ProfileForm({ user }: { user: User }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const phone = String(data.get("phone") ?? "").trim();
    const preferredCurrency = String(data.get("preferredCurrency") ?? "");
    const checks: Record<string, string> = {};
    if (!name) checks.name = "Enter your name.";
    const phoneIssue = phoneError(phone);
    if (phoneIssue) checks.phone = phoneIssue;
    if (!currencies.includes(preferredCurrency)) checks.preferredCurrency = "Choose a supported currency.";
    setErrors(checks); setError(""); setSuccess("");
    if (Object.keys(checks).length) return;
    setBusy(true);
    try { await api<User>("/users/me", { method: "PATCH", body: { name, phone: phone || null, preferredCurrency } }); setSuccess("Your profile has been saved."); }
    catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <section className={ui.card}><h2 className={ui.subtitle}>Personal details</h2><p className={`${ui.muted} mb-6`}>Keep your details up to date.</p>
    <form onSubmit={save} noValidate><fieldset disabled={busy} className="space-y-5">
      <div><label className={ui.label} htmlFor="profile-name">Full name</label><input id="profile-name" name="name" className={ui.input} autoComplete="name" defaultValue={user.name} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "profile-name-error" : undefined} />{errors.name && <p id="profile-name-error" className="text-sm text-magenta-deep">{errors.name}</p>}</div>
      <div><label className={ui.label} htmlFor="profile-email">Email address</label><input id="profile-email" className={ui.input} value={user.email} readOnly /><p className={ui.muted}>Your sign-in email cannot be changed here.</p></div>
      <div><label className={ui.label} htmlFor="profile-phone">Phone number (optional)</label><input id="profile-phone" name="phone" type="tel" className={ui.input} autoComplete="tel" defaultValue={user.phone ?? ""} aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? "profile-phone-error" : undefined} />{errors.phone && <p id="profile-phone-error" className="text-sm text-magenta-deep">{errors.phone}</p>}</div>
      <div><label className={ui.label} htmlFor="profile-currency">Preferred currency</label><select id="profile-currency" name="preferredCurrency" className={ui.input} defaultValue={user.preferredCurrency ?? "USD"} aria-invalid={Boolean(errors.preferredCurrency)} aria-describedby="currency-hint">{currencies.map((currency) => <option key={currency}>{currency}</option>)}</select><p id="currency-hint" className={ui.muted}>Used for itinerary display. Booking payments keep the platform settlement currency.</p>{errors.preferredCurrency && <p className="text-sm text-magenta-deep">{errors.preferredCurrency}</p>}</div>
      {error && <p role="alert" className={ui.error}>{error}</p>}{success && <p role="status" className={ui.success}>{success}</p>}
      <button className={ui.button}>{busy ? "Saving…" : "Save profile"}</button>
    </fieldset></form>
  </section>;
}

export function PasswordForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    const data = new FormData(event.currentTarget);
    const currentPassword = String(data.get("currentPassword") ?? "");
    const newPassword = String(data.get("newPassword") ?? "");
    const checks: Record<string, string> = {};
    if (!currentPassword) checks.currentPassword = "Enter your current password.";
    const validation = passwordError(newPassword);
    if (validation) checks.newPassword = validation;
    if (newPassword !== data.get("confirmPassword")) checks.confirmPassword = "Passwords do not match.";
    setErrors(checks); setError(""); if (Object.keys(checks).length) return;
    setBusy(true);
    try {
      await api("/auth/change-password", { method: "PATCH", body: { currentPassword, newPassword } });
      // Changing a password ends the session; discard retained authenticated pages.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/login?notice=password&next=%2Faccount");
    }
    catch (error) { setError(errorMessage(error)); setBusy(false); }
  }
  return <section className={ui.card}><h2 className={ui.subtitle}>Change password</h2><p className={`${ui.muted} mb-6`}>You will log in again after changing your password.</p>
    <form onSubmit={change} noValidate><fieldset className="space-y-4" disabled={busy}>
      {[["currentPassword", "Current password"], ["newPassword", "New password"], ["confirmPassword", "Confirm new password"]].map(([name, label]) => <div key={name}>
        <label className={ui.label} htmlFor={`change-${name}`}>{label}</label><input className={ui.input} id={`change-${name}`} name={name} type="password" autoComplete={name === "currentPassword" ? "current-password" : "new-password"} aria-invalid={Boolean(errors[name])} aria-describedby={errors[name] ? `${name}-error` : name === "newPassword" ? "password-rules" : undefined} />
        {errors[name] && <p className="text-sm text-magenta-deep" id={`${name}-error`}>{errors[name]}</p>}
      </div>)}
      <p id="password-rules" className={ui.muted}>At least 8 characters, including a letter and a number.</p>
      {error && <p role="alert" className={ui.error}>{error}</p>}
      <button className={ui.button}>{busy ? "Changing password…" : "Change password"}</button>
    </fieldset></form>
  </section>;
}

export function DeactivateForm() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function deactivate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    const password = String(new FormData(event.currentTarget).get("password") ?? "");
    setError(""); if (!password) { setError("Enter your current password to confirm."); return; }
    setBusy(true);
    try {
      let result = await deactivateAccount(password);
      if (result.status === 401 && await refreshSession()) result = await deactivateAccount(password);
      if (!result.ok) throw new ApiError(result.status ?? 503, result.message ?? "Deactivation could not be completed.");
      // Deactivation ends the session; discard retained authenticated pages.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/login?notice=deactivated");
    }
    catch (error) { setError(errorMessage(error)); setBusy(false); }
  }
  return <section className={`${ui.card} border-magenta`}><h2 className={ui.subtitle}>Deactivate account</h2><p className={`${ui.muted} my-4`}>Your public posts and itineraries will be hidden, and you will no longer be able to log in. Upcoming confirmed bookings or active payment holds can prevent deactivation.</p>
    <button className={ui.danger} onClick={() => { setError(""); dialog.current?.showModal(); }}>Deactivate account</button>
    <dialog ref={dialog} aria-labelledby="deactivate-title" onCancel={(event) => { if (busy) event.preventDefault(); }} className="m-auto w-[min(94vw,30rem)] border-[1.5px] border-navy bg-cream-light p-6 text-navy shadow-[0.45rem_0.45rem_0_rgb(35_42_77/0.2)] backdrop:bg-navy/40">
      <h2 id="deactivate-title" className={ui.subtitle}>Deactivate your account?</h2><p className={`${ui.muted} my-4`}>This ends your session and hides your public content. Enter your password to confirm.</p>
      <form onSubmit={deactivate}><label className={ui.label} htmlFor="deactivate-password">Current password</label><input id="deactivate-password" name="password" type="password" autoComplete="current-password" className={ui.input} disabled={busy} required />
        {error && <p role="alert" className={`${ui.error} mt-4`}>{error}</p>}
        <div className="mt-6 flex flex-wrap gap-3"><button className={ui.secondary} type="button" disabled={busy} onClick={() => { dialog.current?.close(); (dialog.current?.querySelector("form") as HTMLFormElement)?.reset(); }}>Keep my account</button><button className={ui.danger} disabled={busy}>{busy ? "Deactivating…" : "Confirm deactivation"}</button></div>
      </form>
    </dialog>
  </section>;
}
