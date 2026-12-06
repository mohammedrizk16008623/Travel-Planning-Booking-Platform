import { Suspense } from "react";
import { Loading } from "@/features/platform/components";
import type { SearchParams } from "@/features/platform/types";
import { ui } from "@/features/platform/ui";
import { AuthForm } from "./AuthForm";
import { authTitles } from "./config";
import type { AuthMode } from "./config";

export function AuthPage({ mode, searchParams }: { mode: AuthMode; searchParams: SearchParams }) {
  return <main className="mx-auto grid max-w-5xl gap-12 px-4 py-12 sm:px-8 lg:grid-cols-2 lg:py-20">
    <section className="self-center space-y-5"><p className="text-xs font-bold uppercase tracking-[0.2em] text-sky-800">A little planning. A world of possibility.</p><h1 className={ui.title}>{authTitles[mode]}</h1>
      <p className="max-w-md text-lg leading-8 text-slate-600">Your plans, your stories, and your next adventure. Keep them together in one place.</p>
      {mode === "temporary" && <p className={ui.muted}>Use the temporary password your administrator provided, then choose a password only you know.</p>}
      {mode === "forgot" && <p className={ui.muted}>If email recovery is unavailable, ask an administrator to reset your password.</p>}
    </section>
    <section aria-label={authTitles[mode]} className={ui.card}><Suspense fallback={<Loading />}><Fields mode={mode} searchParams={searchParams} /></Suspense></section>
  </main>;
}

async function Fields({ mode, searchParams }: { mode: AuthMode; searchParams: SearchParams }) {
  const params = await searchParams;
  const get = (key: string) => typeof params[key] === "string" ? params[key] as string : undefined;
  const notices: Record<string, string> = { password: "Password changed. Log in with your new password.", logout: "You have been logged out.", deactivated: "Your account has been deactivated.", expired: "Your session ended. Log in to continue." };
  return <AuthForm mode={mode} next={get("next")} initialEmail={get("email")} initialToken={get("token")} notice={notices[get("notice") ?? ""]} />;
}
