import Link from "next/link";
import type { ReactNode } from "react";
import Navbar from "@/components/site/Navbar";
import { ui } from "./ui";
import "./frame.css";

/**
 * GEN-14, GEN-15, GEN-17: the shell of every page outside the home page.
 * The site's own navbar (components/site/Navbar.tsx) sits over the top. Pages
 * that open on the sky (SkyBackdrop.tsx) run up under the bar; the rest sit on
 * cream paper below it, with the account links under it (frame.css).
 */
export function PlatformFrame({ children }: { children: ReactNode }) {
  return (
    <div className="platform-frame flex min-h-screen flex-col bg-cream font-body text-ink [color-scheme:light]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:border-2 focus:border-navy focus:bg-cream-light focus:px-4 focus:py-3 focus:font-bold focus:text-navy"
      >
        Skip to content
      </a>
      <Navbar />
      <nav aria-label="Account navigation" className="platform-subnav border-b-[1.5px] border-navy/15">
        <div className="mx-auto flex max-w-6xl justify-end gap-6 px-4 py-3 font-display text-xs font-semibold uppercase tracking-[0.14em] text-navy sm:px-8">
          <Link className="hover:text-magenta" href="/blog">
            Travel stories
          </Link>
          <Link className="hover:text-magenta" href="/account">
            My account
          </Link>
        </div>
      </nav>
      <div id="main-content" className="flex w-full min-w-0 flex-1 flex-col">
        {children}
      </div>
    </div>
  );
}

/**
 * Existing shared loading state.
 * Preserve the export for all current consumers.
 */
export function Loading() {
  return (
    <p className={ui.muted} role="status">
      Loading your workspace…
    </p>
  );
}
