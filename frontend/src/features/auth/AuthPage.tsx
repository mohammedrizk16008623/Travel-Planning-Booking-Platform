import Link from "next/link";
import { Suspense } from "react";
import SkyBackdrop from "@/components/site/SkyBackdrop";
import { Loading } from "@/features/platform/components";
import { safeReturnTo } from "@/features/platform/navigation";
import type { SearchParams } from "@/features/platform/types";
import { AuthForm } from "./AuthForm";
import "./AuthPage.css";
import { authTitles } from "./config";
import type { AuthMode } from "./config";

/** The way to the other page, right under the title: nothing is left to find below the button */
const OTHER: Record<AuthMode, { ask: string; label: string; path: string }> = {
  login: { ask: "New here?", label: "Create an account", path: "/register" },
  register: { ask: "Already have an account?", label: "Log in", path: "/login" },
  temporary: { ask: "Already changed it?", label: "Log in", path: "/login" },
  forgot: { ask: "Remembered it?", label: "Log in", path: "/login" },
  reset: { ask: "No code yet?", label: "Send one", path: "/forgot-password" },
  verify: { ask: "No email?", label: "Send another", path: "/resend-verification" },
  resend: { ask: "Already verified?", label: "Log in", path: "/login" },
};

const HELP: Partial<Record<AuthMode, string>> = {
  temporary: "Use the temporary password your administrator gave you, then choose one only you know.",
  forgot: "We will email you a code. If no email arrives, an administrator can reset your password.",
};

export function AuthPage({ mode, searchParams }: { mode: AuthMode; searchParams: SearchParams }) {
  // Up in the sky, as on the home page: the greeting in cream poster type and
  // one plain column of fields under it, floating above the hero's clouds
  return <SkyBackdrop variant="full">
    <main className="auth-main">
      <header className="auth-head">
        <h1 className="auth-title">{authTitles[mode]}</h1>
        {HELP[mode] && <p className="auth-help">{HELP[mode]}</p>}
        <p className="auth-other">
          {OTHER[mode].ask}{" "}
          <Suspense fallback={<Link href={OTHER[mode].path}>{OTHER[mode].label}</Link>}>
            <OtherLink mode={mode} searchParams={searchParams} />
          </Suspense>
        </p>
      </header>
      <section aria-label={authTitles[mode]} className="auth-region">
        <Suspense fallback={<Loading />}><Fields mode={mode} searchParams={searchParams} /></Suspense>
      </section>
    </main>
  </SkyBackdrop>;
}

const param = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);

/** Keeps where the traveller was going (ACC-10) while they change page */
async function OtherLink({ mode, searchParams }: { mode: AuthMode; searchParams: SearchParams }) {
  const next = param((await searchParams).next);
  const { label, path } = OTHER[mode];
  return <Link href={next ? `${path}?next=${encodeURIComponent(safeReturnTo(next))}` : path}>{label}</Link>;
}

async function Fields({ mode, searchParams }: { mode: AuthMode; searchParams: SearchParams }) {
  const params = await searchParams;
  const notices: Record<string, string> = { password: "Password changed. Log in with your new password.", logout: "You have been logged out.", deactivated: "Your account has been deactivated.", expired: "Log in to continue. If you were logged in, your session has ended." };
  return <AuthForm mode={mode} next={param(params.next)} initialEmail={param(params.email)} initialToken={param(params.token)} notice={notices[param(params.notice) ?? ""]} />;
}
