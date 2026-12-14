"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { api } from "@/features/platform/client";
import { ApiError, errorMessage } from "@/features/platform/errors";
import { roleHome, safeReturnTo } from "@/features/platform/navigation";
import type { User } from "@/features/platform/types";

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
  const [shown, setShown] = useState(false);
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
      // The first wrong field down the page, not the first one checked
      Array.from(form.current?.elements ?? []).find((element): element is HTMLInputElement => element instanceof HTMLInputElement && element.name in check)?.focus();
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

  type Options = { autoComplete?: string; hint?: string; value?: string; aside?: ReactNode; half?: boolean };
  function field(name: string, label: string, type = "text", { autoComplete, hint, value, aside, half }: Options = {}) {
    const error = errors[name];
    return <div key={name} className={`auth-field ${half ? "" : "auth-full"}`} data-wrong={error ? "" : undefined}>
      <div className="auth-field-top"><label htmlFor={name}>{label}</label>{aside}</div>
      <input className="auth-input" id={name} name={name} type={type === "password" && shown ? "text" : type} autoComplete={autoComplete} defaultValue={value}
        autoCapitalize={type === "email" || type === "password" ? "none" : undefined} spellCheck={type === "text" && name === "name" ? undefined : false}
        required aria-invalid={Boolean(error)} aria-describedby={error ? `${name}-error` : hint ? `${name}-hint` : undefined} />
      {hint && !error && <p id={`${name}-hint`} className="auth-note">{hint}</p>}
      {error && <p id={`${name}-error`} className="auth-error">{error}</p>}
    </div>;
  }
  const show = <button type="button" className="auth-show" aria-pressed={shown} onClick={() => setShown((now) => !now)}>{shown ? "Hide" : "Show"}</button>;
  const rules = "At least 8 characters, with a letter and a number.";
  const choosing = ["register", "temporary", "reset"].includes(mode);

  return <div className="auth-column" data-wide={choosing || undefined}>
    {notice && !failure && !success && <p role="status" className="auth-message">{notice}</p>}
    {success && <p role="status" className="auth-message">{success}</p>}
    {failure && <div role="alert" className="auth-message"><p>{failure}</p>
      {code === "PASSWORD_CHANGE_REQUIRED" && <Link className="mt-1 inline-block" href={href("/change-temporary-password", true)}>Choose your own password</Link>}
      {code === "EMAIL_VERIFICATION_REQUIRED" && <Link className="mt-1 inline-block" href={href("/verify-email", true)}>Verify your email or get another code</Link>}
    </div>}
    {!complete && <form ref={form} onSubmit={submit} noValidate>
      <fieldset disabled={busy} className="auth-fields">
        {mode === "register" && field("name", "Full name", "text", { autoComplete: "name", half: true })}
        {["login", "register", "temporary", "forgot", "resend"].includes(mode) && field("email", "Email address", "email", { autoComplete: "username", value: initialEmail, half: mode === "register" })}
        {["login", "resend"].includes(mode) && field("password", "Password", "password", { autoComplete: "current-password", aside: <span className="flex gap-4">{mode === "login" && <Link href={href("/forgot-password")}>Forgot password?</Link>}{show}</span> })}
        {mode === "temporary" && field("temporaryPassword", "Temporary password", "password", { autoComplete: "current-password" })}
        {["verify", "reset"].includes(mode) && field("token", "Email code", "text", { autoComplete: "one-time-code", hint: "Paste the whole code from your email.", value: initialToken })}
        {choosing && field(mode === "register" ? "password" : "newPassword", mode === "register" ? "Password" : "New password", "password", { autoComplete: "new-password", hint: rules, aside: show, half: true })}
        {choosing && field("confirmPassword", "Confirm password", "password", { autoComplete: "new-password", half: true })}
        {mode === "register" && <div className="auth-field auth-full" data-wrong={errors.consent ? "" : undefined}>
          <label className="auth-check"><input type="checkbox" name="consent" aria-invalid={Boolean(errors.consent)} aria-describedby={errors.consent ? "consent-error" : undefined} />I accept the terms and the privacy policy.</label>
          {errors.consent && <p id="consent-error" className="auth-error">{errors.consent}</p>}
        </div>}
        <button className="auth-submit auth-full" type="submit">{busy ? "Please wait…" : <>{actionLabels[mode]}<Arrow /></>}</button>
      </fieldset>
    </form>}
    {complete && <div className="auth-fields">
      <Link className="auth-submit auth-full" href={href(verificationNeeded || mode === "resend" ? "/verify-email" : mode === "forgot" ? "/reset-password" : "/login", true)}>{verificationNeeded || mode === "resend" ? "Enter the code" : mode === "forgot" ? "Enter the reset code" : "Continue to log in"}<Arrow /></Link>
    </div>}
  </div>;
}

function Arrow() {
  return <svg aria-hidden viewBox="0 0 20 12" fill="none" stroke="currentColor" strokeWidth="2"><path d="M0 6h17M12 1l5 5-5 5" /></svg>;
}
