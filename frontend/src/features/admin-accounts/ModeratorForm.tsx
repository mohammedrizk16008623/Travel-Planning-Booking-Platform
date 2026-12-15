"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import type { Provider } from "./types";
import { ui } from "./ui";

type Field = "name" | "email" | "providerId" | "temporaryPassword";
type ModeratorRole = "hotel_moderator" | "airline_moderator";
type CreatedModerator = { name: string; email: string; providerId: string };

export function ModeratorForm({ providers }: { providers: Provider[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [error, setError] = useState("");
  const [created, setCreated] = useState<(CreatedModerator & { providerName?: string }) | null>(null);
  const [role, setRole] = useState<ModeratorRole>("hotel_moderator");
  const providerLabel = role === "hotel_moderator" ? "Hotel" : "Airline";
  const options = providers.filter((provider) => provider.type === providerLabel.toLowerCase());

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const form = event.currentTarget;
    const values = new FormData(form);
    const body = {
      name: String(values.get("name") ?? "").trim(),
      email: String(values.get("email") ?? "").trim(),
      role,
      providerId: String(values.get("providerId") ?? "").trim(),
      temporaryPassword: String(values.get("temporaryPassword") ?? ""),
    };

    const validation: Partial<Record<Field, string>> = {};
    if (!body.name || body.name.length > 100) {
      validation.name = "Enter a name of 1 to 100 characters.";
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) {
      validation.email = "Enter a valid email address.";
    }
    if (!/^[a-f\d]{24}$/i.test(body.providerId)) {
      validation.providerId = `Choose the ${providerLabel.toLowerCase()} this moderator will manage.`;
    }
    if (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(body.temporaryPassword)) {
      validation.temporaryPassword = "Use at least 8 characters, including a letter and a number.";
    }

    setErrors(validation);
    setError("");
    setCreated(null);
    const firstInvalid = Object.keys(validation)[0];

    if (firstInvalid) {
      const field = form.elements.namedItem(firstInvalid);
      if (field instanceof HTMLElement) field.focus();
      return;
    }

    setBusy(true);
    try {
      const result = await api<{ moderator: CreatedModerator }>("/admin/moderators", {
        method: "POST",
        body,
      });
      setCreated({ ...result.moderator, providerName: options.find((option) => option.id === body.providerId)?.name });
      form.reset();
      setRole("hotel_moderator");
      router.refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function fieldError(field: Field) {
    return errors[field] ? <p id={`${field}-error`} className={`${ui.error} mt-2`}>{errors[field]}</p> : null;
  }

  return (
    <div className="max-w-2xl space-y-5">
      {created && (
        <section role="status" className={`${ui.success} break-words`}>
          <h2 className={ui.subtitle}>Moderator created</h2>
          <p>{created.name} ({created.email}) now manages {created.providerName ?? "the chosen provider"}.</p>
          <p className="mt-2">Share the temporary password privately. It must be replaced on first sign-in.</p>
          <Link href="/admin/accounts" className="mt-3 inline-block underline" prefetch={false}>
            View accounts
          </Link>
        </section>
      )}
      <form onSubmit={submit} noValidate className={`${ui.card} space-y-5`}>
        <fieldset disabled={busy} className="min-w-0 space-y-5">
          <legend className="sr-only">New moderator details</legend>
          <div>
            <label className={ui.label} htmlFor="moderator-name">Full name</label>
            <input className={ui.input} id="moderator-name" name="name" autoComplete="name"
              required maxLength={100} aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? "name-error" : undefined} />
            {fieldError("name")}
          </div>
          <div>
            <label className={ui.label} htmlFor="moderator-email">Email</label>
            <input className={ui.input} id="moderator-email" name="email" type="email"
              autoComplete="email" required aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? "email-error" : undefined} />
            {fieldError("email")}
          </div>
          <div>
            <label className={ui.label} htmlFor="moderator-role">Moderator role</label>
            <select className={ui.input} id="moderator-role" value={role}
              onChange={(event) => setRole(event.target.value === "airline_moderator" ? "airline_moderator" : "hotel_moderator")}>
              <option value="hotel_moderator">Hotel moderator</option>
              <option value="airline_moderator">Airline moderator</option>
            </select>
          </div>
          <div>
            <label className={ui.label} htmlFor="moderator-provider">{providerLabel}</label>
            <select key={role} className={ui.input} id="moderator-provider" name="providerId" defaultValue=""
              required aria-invalid={Boolean(errors.providerId)}
              aria-describedby={errors.providerId ? "providerId-error provider-help" : "provider-help"}>
              <option value="">{options.length ? `Choose ${role === "hotel_moderator" ? "a hotel" : "an airline"}` : `No ${providerLabel.toLowerCase()} without a moderator`}</option>
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}{option.code ? ` (${option.code})` : ""}{option.isActive ? "" : ", deactivated"}
                </option>
              ))}
            </select>
            {fieldError("providerId")}
            <p className={`${ui.muted} mt-2`} id="provider-help">
              Only {providerLabel.toLowerCase()}s with no moderator are listed.{" "}
              <Link className="underline" href={role === "hotel_moderator" ? "/admin/hotels/new" : "/admin/airlines/new"} prefetch={false}>
                Add {role === "hotel_moderator" ? "a hotel" : "an airline"}
              </Link>
            </p>
          </div>
          <div>
            <label className={ui.label} htmlFor="moderator-password">Temporary password</label>
            <input className={ui.input} id="moderator-password" name="temporaryPassword"
              type="password" autoComplete="new-password" required minLength={8}
              aria-invalid={Boolean(errors.temporaryPassword)}
              aria-describedby={errors.temporaryPassword ? "temporaryPassword-error password-help" : "password-help"} />
            {fieldError("temporaryPassword")}
            <p className={`${ui.muted} mt-2`} id="password-help">
              At least 8 characters, including a letter and a number.
            </p>
          </div>
        </fieldset>
        {error && <p role="alert" className={ui.error}>{error}</p>}
        <button className={ui.button} disabled={busy}>
          {busy ? "Creating moderator…" : "Create moderator"}
        </button>
      </form>
    </div>
  );
}