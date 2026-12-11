"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { api } from "@/features/platform/client";
import { ApiError, errorMessage } from "@/features/platform/errors";
import { roleHome, safeReturnTo } from "@/features/platform/navigation";
import type { User } from "@/features/platform/types";
import { ui } from "@/features/platform/ui";

// GEN-16: the boarding pass's own fields and links, in the Contrail look
// (cream fields with a navy rule, navy links with a magenta underline; magenta
// is never a fill, so the main action is the site's slanted cream button)
const pass = {
  input: "mt-1 w-full border-[1.5px] border-navy/30 bg-cream px-3 py-2.5 font-display text-base font-semibold text-navy placeholder:font-normal placeholder:text-navy/40 focus:border-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-magenta aria-[invalid=true]:border-magenta",
  link: "font-semibold text-navy underline decoration-magenta decoration-2 underline-offset-4 hover:text-magenta-deep",
  primary: "btn-slant w-full justify-center text-sm",
};
import { emailError, passwordError, tokenError } from "./validation";
import type { AuthMode } from "./config";

const actionLabels: Record<AuthMode, string> = {
  login: "Log in", register: "Create account", temporary: "Set password and log in",
  forgot: "Send reset email", reset: "Reset password", verify: "Verify email", resend: "Resend verification",
};

export function AuthForm({ mode, next, initialEmail = "", initialToken = "", notice }: {
  mode: AuthMode; next?: string; initialEmail?: string; initialToken?: string; notice?: string;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState("");
  const [complete, setComplete] = useState(false);
  const [email, setEmail] = useState(initialEmail);
  const [verificationNeeded, setVerificationNeeded] = useState(false);
  const returnTo = next ? safeReturnTo(next) : undefined;
  const href = (path: string, withEmail = false) => {
    const query = new URLSearchParams();
    if (returnTo) query.set("next", returnTo);
    if (withEmail && email) query.set("email", email);
    return `${path}${query.size ? `?${query}` : ""}`;
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? "");
    const submittedEmail = value("email").trim();
    const check: Record<string, string> = {};
    const add = (key: string, message?: string) => { if (message) check[key] = message; };
    if (["login", "register", "temporary", "forgot", "resend"].includes(mode)) add("email", emailError(submittedEmail));
    if (mode === "register") {
      if (!value("name").trim()) add("name", "Enter your name.");
      if (!data.has("consent")) add("consent", "Accept the terms and privacy policy to create an account.");
    }
    if (["login", "resend"].includes(mode) && !value("password")) add("password", "Enter your password.");
    if (mode === "temporary" && !value("temporaryPassword")) add("temporaryPassword", "Enter the temporary password provided by your administrator.");
    if (["register", "temporary", "reset"].includes(mode)) {
      const key = mode === "register" ? "password" : "newPassword";
      add(key, passwordError(value(key)));
      if (value("confirmPassword") !== value(key)) add("confirmPassword", "Passwords do not match.");
    }
    if (["reset", "verify"].includes(mode)) add("token", tokenError(value("token").trim()));
    setErrors(check); setFailure(""); setCode(""); setSuccess("");
    if (Object.keys(check).length) {
      (form.current?.elements.namedItem(Object.keys(check)[0]) as HTMLElement | null)?.focus();
      return;
    }
    setBusy(true);
    try {
      if (mode === "login" || mode === "temporary") {
        const result = await api<{ user: User }>(mode === "login" ? "/auth/login" : "/auth/change-temporary-password", {
          method: "POST", body: mode === "login" ? { email: submittedEmail, password: value("password") }
            : { email: submittedEmail, temporaryPassword: value("temporaryPassword"), newPassword: value("newPassword") },
        });
        // A full navigation discards any cached UI belonging to an earlier user.
        window.location.assign(returnTo ?? roleHome(result.user.role));
        return;
      }
      if (mode === "register") {
        const result = await api<{ message: string; emailVerificationRequired?: boolean; verificationEmailSent?: boolean }>("/auth/register", {
          method: "POST", body: { name: value("name").trim(), email: submittedEmail, password: value("password"), termsAccepted: true, privacyAccepted: true },
        });
        setVerificationNeeded(Boolean(result.emailVerificationRequired));
        setSuccess(result.emailVerificationRequired
          ? result.verificationEmailSent ? "Account created. Check your email for a verification code before logging in." : "Account created, but the verification email could not be delivered. Request another email below."
          : "Account created. You can now log in.");
      } else {
        const paths = { forgot: "/auth/forgot-password", reset: "/auth/reset-password", verify: "/auth/verify-email", resend: "/auth/resend-verification" } as const;
        const body = mode === "forgot" ? { email: submittedEmail }
          : mode === "resend" ? { email: submittedEmail, password: value("password") }
          : mode === "reset" ? { token: value("token").trim(), newPassword: value("newPassword") }
          : { token: value("token").trim() };
        // Links containing a code use the documented GET variant after an
        // explicit click; manually entered codes use POST. Never verify in prefetch.
        const linkVerification = mode === "verify" && initialToken === value("token").trim() && initialToken !== "";
        const result = await api<{ message: string }>(linkVerification ? `${paths[mode]}?token=${encodeURIComponent(initialToken)}` : paths[mode],
          linkVerification ? {} : { method: "POST", body });
        setSuccess(result.message || "Request completed successfully.");
      }
      if (submittedEmail) setEmail(submittedEmail);
      setComplete(true);
      form.current?.reset();
    } catch (error) {
      setFailure(errorMessage(error));
      if (error instanceof ApiError) setCode(error.code ?? "");
      if (submittedEmail) setEmail(submittedEmail);
    } finally { setBusy(false); }
  }

  function field(name: string, label: string, type = "text", autoComplete?: string, hint?: string, defaultValue?: string) {
    return <div key={name}>
      <label className={ui.label} htmlFor={name}>{label}</label>
      <input className={pass.input} id={name} name={name} type={type} autoComplete={autoComplete} defaultValue={defaultValue}
        required aria-invalid={Boolean(errors[name])} aria-describedby={errors[name] ? `${name}-error` : hint ? `${name}-hint` : undefined} />
      {hint && <p id={`${name}-hint`} className={ui.muted}>{hint}</p>}
      {errors[name] && <p id={`${name}-error`} className="mt-1 text-xs font-semibold text-magenta-deep">{errors[name]}</p>}
    </div>;
  }

  return <div className="space-y-5">
    {notice && <p role="status" className={ui.success}>{notice}</p>}
    {success && <p role="status" className={ui.success}>{success}</p>}
    {failure && <div role="alert" className={ui.error}><p>{failure}</p>
      {code === "PASSWORD_CHANGE_REQUIRED" && <Link className="mt-2 inline-block font-semibold underline" href={href("/change-temporary-password", true)}>Choose your own password</Link>}
      {code === "EMAIL_VERIFICATION_REQUIRED" && <Link className="mt-2 inline-block font-semibold underline" href={href("/verify-email", true)}>Verify email or request another code</Link>}
    </div>}
    {!complete && <form ref={form} onSubmit={submit} noValidate>
      <fieldset disabled={busy} className="space-y-5">
        {mode === "register" && field("name", "Full name", "text", "name")}
        {["login", "register", "temporary", "forgot", "resend"].includes(mode) && field("email", "Email address", "email", "username", undefined, initialEmail)}
        {["login", "register", "resend"].includes(mode) && field("password", "Password", "password", mode === "register" ? "new-password" : "current-password", mode === "register" ? "At least 8 characters, including a letter and a number." : undefined)}
        {mode === "temporary" && field("temporaryPassword", "Temporary password", "password", "current-password")}
        {["verify", "reset"].includes(mode) && field("token", "Email code", "text", "one-time-code", "Paste the complete code from your email.", initialToken)}
        {["temporary", "reset"].includes(mode) && field("newPassword", "New password", "password", "new-password", "At least 8 characters, including a letter and a number.")}
        {["register", "temporary", "reset"].includes(mode) && field("confirmPassword", "Confirm password", "password", "new-password")}
        {mode === "register" && <div>
          <label className="flex items-start gap-3 text-sm leading-6"><input className="mt-1 size-4 accent-magenta" type="checkbox" name="consent" aria-invalid={Boolean(errors.consent)} aria-describedby={errors.consent ? "consent-error" : undefined} />I accept the platform terms and privacy policy.</label>
          {errors.consent && <p id="consent-error" className="text-sm text-magenta-deep">{errors.consent}</p>}
        </div>}
        <button className={pass.primary} type="submit"><span>{busy ? "Please wait…" : actionLabels[mode]}</span></button>
      </fieldset>
    </form>}
    {complete && <div className="flex flex-wrap gap-3">
      <Link className="btn-slant text-sm" href={href(verificationNeeded || mode === "resend" ? "/verify-email" : mode === "forgot" ? "/reset-password" : "/login", true)}><span>{verificationNeeded || mode === "resend" ? "Enter verification code" : mode === "forgot" ? "Enter reset code" : "Continue to login"}</span></Link>
      {verificationNeeded && <Link className={ui.secondary} href={href("/resend-verification", true)}>Resend verification</Link>}
    </div>}
    <div className="flex flex-wrap gap-x-5 gap-y-3 border-t-[1.5px] border-dashed border-navy/25 pt-4 text-sm">
      {mode !== "login" && <Link className={pass.link} href={href("/login")}>Back to login</Link>}
      {mode === "login" && <><Link className={pass.link} href={href("/register")}>Create an account</Link><Link className={pass.link} href={href("/forgot-password")}>Forgot password?</Link></>}
      {mode === "verify" && <Link className={pass.link} href={href("/resend-verification", true)}>Request another email</Link>}
    </div>
  </div>;
}
