import { Suspense } from "react";
import SkyBackdrop from "@/components/site/SkyBackdrop";
import { Loading } from "@/features/platform/components";
import type { SearchParams } from "@/features/platform/types";
import { AuthForm } from "./AuthForm";
import "./AuthPage.css";
import { authTitles } from "./config";
import type { AuthMode } from "./config";

export function AuthPage({ mode, searchParams }: { mode: AuthMode; searchParams: SearchParams }) {
  // Up in the sky, as on the home page: the greeting in cream poster type
  // with a hard navy shadow (so it reads on the pale sky too), and the form
  // on a cream boarding pass floating above the clouds (AuthPage.css)
  return <SkyBackdrop variant="full">
    <main className="mx-auto grid min-h-dvh max-w-6xl items-center gap-10 px-5 pb-[max(9rem,24svh)] pt-28 sm:px-10 lg:grid-cols-[1.05fr_1fr] lg:gap-16">
      <section className="space-y-5 text-navy">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-navy/80">A little planning. A world of possibility.</p>
        <h1 className="font-display text-[clamp(2.6rem,6vw,4.75rem)] font-extrabold uppercase italic leading-[0.92] tracking-[-0.04em] text-cream-light [text-shadow:0.045em_0.05em_0_var(--color-navy)]">{authTitles[mode]}</h1>
        <p className="max-w-md text-lg font-medium leading-8 text-navy">Your plans, your stories, and your next adventure. Keep them together in one place.</p>
        {mode === "temporary" && <p className="max-w-md text-sm leading-6 text-navy/85">Use the temporary password your administrator provided, then choose a password only you know.</p>}
        {mode === "forgot" && <p className="max-w-md text-sm leading-6 text-navy/85">If email recovery is unavailable, ask an administrator to reset your password.</p>}
      </section>
      <section aria-label={authTitles[mode]} className="auth-pass">
        <div className="auth-pass-paper">
          <div aria-hidden className="auth-pass-stub">
            <span className="font-display text-xl font-extrabold italic tracking-[-0.04em] text-cream-light">contrail</span>
            <span className="font-mono text-[0.7rem] uppercase tracking-[0.2em] text-cream-light/85">Boarding pass</span>
          </div>
          <div className="auth-pass-body"><Suspense fallback={<Loading />}><Fields mode={mode} searchParams={searchParams} /></Suspense></div>
        </div>
      </section>
    </main>
  </SkyBackdrop>;
}

async function Fields({ mode, searchParams }: { mode: AuthMode; searchParams: SearchParams }) {
  const params = await searchParams;
  const get = (key: string) => typeof params[key] === "string" ? params[key] as string : undefined;
  const notices: Record<string, string> = { password: "Password changed. Log in with your new password.", logout: "You have been logged out.", deactivated: "Your account has been deactivated.", expired: "Log in to continue. If you were logged in, your session has ended." };
  return <AuthForm mode={mode} next={get("next")} initialEmail={get("email")} initialToken={get("token")} notice={notices[get("notice") ?? ""]} />;
}
