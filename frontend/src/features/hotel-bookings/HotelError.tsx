"use client";

import Link from "next/link";

import { contrailUi as ui } from "@/features/platform/contrail-ui";

/** Shown when a hotel booking or review page fails to load (GEN-17). */
export function HotelError({
  retry,
  backHref,
  backLabel,
}: {
  retry: () => void;
  backHref: string;
  backLabel: string;
}) {
  return (
    <main className={ui.page}>
      <div className={`${ui.card} flex flex-col items-center gap-4 py-10 text-center`}>
        <h1 className={ui.title}>We could not load this page</h1>
        <p className={ui.muted}>
          The server may be busy or unreachable. Check your connection and try again.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <button type="button" className={ui.button} onClick={() => retry()}>
            Try again
          </button>
          <Link href={backHref} className={ui.secondary}>
            {backLabel}
          </Link>
        </div>
      </div>
    </main>
  );
}