"use client";

import Link from "next/link";

import { ui } from "../ui";

/**
 * Shown when a blog page fails to load, e.g. the backend cannot be reached
 * (GEN-16: understandable error and a way to recover). Rendered inside the
 * blog layout, so the site header and Stories links stay available.
 */
export function BlogError({ retry }: { retry: () => void }) {
  return (
    <main className={ui.pageNarrow}>
      <div className={`${ui.card} flex flex-col items-center gap-4 py-10 text-center`}>
        <h1 className={ui.h2}>We could not load this page</h1>
        <p className={ui.muted}>
          The server may be busy or unreachable. Check your connection and try again.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <button type="button" className={ui.button} onClick={() => retry()}>
            Try again
          </button>
          <Link href="/blog" className={ui.buttonSecondary}>
            Back to the blog
          </Link>
        </div>
      </div>
    </main>
  );
}
