import Link from "next/link";
import { Manrope, Poppins } from "next/font/google";
import type { ReactNode } from "react";

import { ui } from "./ui";

/**
 * GEN-14, GEN-15, GEN-17
 *
 * Shared application shell following the Contrail
 * design system defined in AGENTS.md.
 *
 * All destinations below exist in the current frontend.
 */

const display = Poppins({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  style: ["normal", "italic"],
  variable: "--font-poppins",
  display: "swap",
});

const body = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
  display: "swap",
});

const navigation = [
  { href: "/itineraries", label: "Trips" },
  { href: "/flight-bookings", label: "Flights" },
  { href: "/hotel-bookings", label: "Hotels" },
  { href: "/blog", label: "Stories" },
  { href: "/account", label: "Account" },
] as const;

export function PlatformFrame({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div
      className={[
        display.variable,
        body.variable,
        "flex min-h-screen flex-col",
        "bg-cream font-body text-ink",
        "[color-scheme:light]",
      ].join(" ")}
    >
      {/* Accessible skip navigation */}
      <a
        href="#main-content"
        className={[
          "sr-only",
          "focus:not-sr-only",
          "focus:fixed focus:left-4 focus:top-4",
          "focus:z-50",
          "focus:border-2 focus:border-navy",
          "focus:bg-cream-light",
          "focus:px-4 focus:py-3",
          "focus:font-bold focus:text-navy",
        ].join(" ")}
      >
        Skip to content
      </a>

      {/* Contrail painted-sky navigation */}
      <header className="sky-band text-cream">
        <nav
          aria-label="Main navigation"
          className={[
            "mx-auto flex w-full max-w-6xl",
            "flex-wrap items-center",
            "gap-x-6 gap-y-4",
            "px-4 py-5 sm:px-8",
          ].join(" ")}
        >
          {/* Brand */}
          <Link
            href="/"
            className={[
              "font-display text-2xl",
              "font-extrabold italic",
              "tracking-[-0.04em] lowercase",
              "text-cream",
              "focus-visible:outline-2",
              "focus-visible:outline-offset-4",
              "focus-visible:outline-cream",
            ].join(" ")}
          >
            contrail
          </Link>

          {/* Stepped poster rule */}
          <svg
            aria-hidden="true"
            viewBox="0 0 100 12"
            preserveAspectRatio="none"
            className="hidden h-3 w-16 text-cream/75 md:block"
          >
            <path
              d="M0 10 H55 L62 2 H100"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
            />
          </svg>

          {/* Shared application destinations */}
          <ul
            className={[
              "flex min-w-0 flex-wrap",
              "items-center gap-x-5 gap-y-3",
            ].join(" ")}
          >
            {navigation.map(({ href, label }) => (
              <li key={href}>
                <Link
                  href={href}
                  className={[
                    "text-xs font-bold",
                    "uppercase tracking-[0.14em]",
                    "text-cream",
                    "hover:underline",
                    "hover:underline-offset-4",
                    "focus-visible:outline-2",
                    "focus-visible:outline-offset-4",
                    "focus-visible:outline-cream",
                  ].join(" ")}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      {/* Main page content */}
      <div
        id="main-content"
        className="flex w-full min-w-0 flex-1 flex-col"
      >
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
