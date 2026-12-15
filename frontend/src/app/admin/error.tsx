"use client";
import { contrailUi as ui } from "@/features/platform/contrail-ui";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className={ui.page}><h1 className={ui.title}>Administration is temporarily unavailable</h1><p className={`${ui.muted} my-5`}>We could not load your workspace. Check your connection and try again.</p><button className={ui.button} onClick={reset}>Try again</button></main>;
}
