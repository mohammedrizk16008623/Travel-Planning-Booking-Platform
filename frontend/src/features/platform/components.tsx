import type { CSSProperties, ReactNode } from "react";
import Navbar from "@/components/site/Navbar";
import SkyBackdrop from "@/components/site/SkyBackdrop";
import { ui } from "./ui";
import "./frame.css";

/**
 * GEN-14, GEN-15, GEN-17: the shell of the account and sign-in pages. As in
 * SiteShell.tsx, the site's navbar sits over a band of the home page's sky
 * that fades into the cream paper; the navbar carries the account links.
 * A page that brings its own full sky (the sign-in pages) hides the band,
 * so the bar never sits over two skies (frame.css).
 */
export function PlatformFrame({ children }: { children: ReactNode }) {
  return (
    <div
      style={{ "--sky-band": "clamp(9rem, calc(30svh - 3rem), 12rem)" } as CSSProperties}
      className="platform-frame flex min-h-screen flex-col bg-cream font-body text-ink [color-scheme:light]"
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:border-2 focus:border-navy focus:bg-cream-light focus:px-4 focus:py-3 focus:font-bold focus:text-navy"
      >
        Skip to content
      </a>
      <SkyBackdrop variant="band">
        <div className="platform-body flex min-h-dvh flex-col">
          <Navbar />
          <div id="main-content" className="flex w-full min-w-0 flex-1 flex-col">
            {children}
          </div>
        </div>
      </SkyBackdrop>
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
