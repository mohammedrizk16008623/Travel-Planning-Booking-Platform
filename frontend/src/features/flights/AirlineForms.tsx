"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { errorMessage } from "@/features/platform/errors";
import type { AirlineProfile } from "./types";
import { formApi } from "./form-api";
import { flightUi as ui } from "./ui";

type Field = "name" | "code" | "logo";
type Errors = Partial<Record<Field, string>>;

export function AirlineCreateForm() {
  return <AirlineForm />;
}

export function AirlineProfileForm({ airline }: { airline: AirlineProfile }) {
  return <AirlineForm airline={airline} />;
}

function AirlineForm({ airline }: { airline?: AirlineProfile }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState("");
  const [success, setSuccess] = useState("");

  function field(name: Field) {
    return {
      name,
      id: `airline-${name}`,
      "aria-invalid": !!errors[name],
      "aria-describedby": errors[name] ? `airline-${name}-error` : undefined,
      onChange: () => {
        setErrors((current) => ({ ...current, [name]: undefined }));
        setFailure("");
        setSuccess("");
      },
    };
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const invalid: Errors = {};
    const name = String(data.get("name") ?? "").trim();
    const code = String(data.get("code") ?? "").trim().toUpperCase();
    if (!name) invalid.name = "Enter an airline name.";
    if (!code) invalid.code = "Enter an airline code.";
    data.set("name", name);
    data.set("code", code);
    const logo = data.get("logo");
    if (logo instanceof File) {
      if (!logo.size) data.delete("logo");
      else if (logo.size > 5 * 1024 * 1024) invalid.logo = "The logo must be 5 MB or smaller.";
      else if (!["image/png", "image/jpeg"].includes(logo.type)) invalid.logo = "Choose a PNG or JPEG logo.";
    }
    setErrors(invalid);
    setFailure("");
    setSuccess("");
    if (Object.keys(invalid).length) return;

    setBusy(true);
    try {
      if (airline) {
        await formApi(`/airlines/${airline.id}`, "PATCH", data);
        setSuccess("Airline profile updated.");
        router.refresh();
      } else {
        const created = await formApi<AirlineProfile>("/airlines", "POST", data);
        form.reset();
        setSuccess(`${created.name} was created. You can now assign its moderator from the Moderators section.`);
      }
    } catch (error) {
      const message = errorMessage(error);
      const fieldName = (["name", "code", "logo"] as const).find((key) => new RegExp(`\\b${key}\\b`, "i").test(message));
      if (fieldName) setErrors({ [fieldName]: message });
      else setFailure(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={ui.sheet}>
      {airline && (
        <div className="flex items-start justify-between gap-4">
          <div><p className={ui.eyebrow}>Your airline</p><h2 className={ui.subtitle}>Airline profile</h2></div>
          {airline.logoUrl && /* eslint-disable-next-line @next/next/no-img-element -- the logo is served by the backend */
            <img src={airline.logoUrl} alt={`${airline.name} logo`} className="size-14 shrink-0 border-[1.5px] border-navy bg-cream-light object-contain p-1" />}
        </div>
      )}
      <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_8rem]">
        <div>
          <label htmlFor="airline-name" className={ui.label}>{airline ? "Name" : "Airline name"}</label>
          <input {...field("name")} required defaultValue={airline?.name} minLength={airline ? undefined : 2} maxLength={airline ? undefined : 100} className={ui.input} />
          {errors.name && <p role="alert" id="airline-name-error" className={ui.error}>{errors.name}</p>}
        </div>
        <div>
          <label htmlFor="airline-code" className={ui.label}>IATA code</label>
          <input {...field("code")} required defaultValue={airline?.code} minLength={airline ? undefined : 2} maxLength={airline ? undefined : 3} className={`${ui.input} uppercase`} />
          {errors.code && <p role="alert" id="airline-code-error" className={ui.error}>{errors.code}</p>}
        </div>
      </div>
      <div>
        <label htmlFor="airline-logo" className={ui.label}>
          {airline?.logoUrl ? "Replace logo" : "Logo"} <span className="normal-case tracking-normal text-navy/45">(PNG or JPEG, up to 5 MB)</span>
        </label>
        <input {...field("logo")} type="file" accept="image/png,image/jpeg" className={ui.file} />
        {errors.logo && <p role="alert" id="airline-logo-error" className={ui.error}>{errors.logo}</p>}
      </div>
      {failure && <p role="alert" className={ui.error}>{failure}</p>}
      {success && <p role="status" className={ui.success}>{success}</p>}
      <div className={ui.actions}>
        <button disabled={busy} className="btn-slant" type="submit">
          <span>{airline ? (busy ? "Saving…" : "Save profile") : (busy ? "Creating…" : "Create airline")}</span>
        </button>
      </div>
    </form>
  );
}


