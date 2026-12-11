import type { Metadata } from "next";
import Link from "next/link";
import Navbar from "@/components/site/Navbar";
import SkyBackdrop from "@/components/site/SkyBackdrop";
import "./not-found.css";

export const metadata: Metadata = { title: "Page not found | Contrail", robots: { index: false } };

/**
 * The site's 404 (GEN-16), for an unknown address and for every page that
 * calls notFound(). It takes the place of the section's own frame, so it
 * brings the navbar and the full sky itself, as the sign-in pages do. The
 * poster's compass rose stands in for the zero.
 */
export default function NotFound() {
  return (
    <div className="bg-cream font-body text-ink [color-scheme:light]">
      <SkyBackdrop variant="full">
        <Navbar />
        <main className="mx-auto flex min-h-dvh max-w-3xl flex-col items-center justify-center px-5 pb-[max(9rem,26svh)] pt-24 text-center text-navy">
          <p className="sr-only">Error 404</p>
          <div aria-hidden className="lost-number">
            <span>4</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/art/compass-rose.webp" alt="" width={260} height={276} className="lost-compass" />
            <span>4</span>
          </div>
          <h1 className="mt-8 font-display text-[clamp(1.6rem,4.5vw,2.6rem)] font-extrabold italic leading-[1.05] tracking-[-0.035em]">
            You’ve flown off the map
          </h1>
          <p className="mt-3 max-w-md font-medium leading-7">This page doesn’t exist, or it has moved.</p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
            <Link href="/" className="btn-slant text-sm">
              <span>Back to home</span>
            </Link>
            <Link href="/flights" className="btn-slant-ghost text-sm hover:text-magenta-deep">
              Find a flight
            </Link>
          </div>
        </main>
      </SkyBackdrop>
    </div>
  );
}
