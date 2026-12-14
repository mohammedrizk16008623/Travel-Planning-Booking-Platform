import Link from "next/link";
import { Suspense, type CSSProperties, type ReactNode } from "react";
import Navbar from "./Navbar";
import { SectionLinkList, SectionLinks } from "./SectionLinks";
import SkyBackdrop from "./SkyBackdrop";

export type MenuLink = { href: string; label: string };

/**
 * The frame of every page outside the home page and the sign-in pages: the
 * site's navbar over a band of the home page's sky that fades into the cream
 * paper the page sits on, with the section's own links up in the sky.
 *
 * `band` is how far down the sky reaches. "short" (the default) ends above the
 * page title, so pages written for cream paper need no changes; "tall" runs
 * behind the title too, for pages that set their title in cream (the blog).
 */
export function SiteShell({
  children,
  menu,
  band = "short",
}: {
  children: ReactNode;
  menu?: ReactNode;
  band?: "short" | "tall";
}) {
  // Without a row of section links the page starts 3rem higher, so the band
  // ends 3rem sooner too and the title still sits on the cream
  const short = menu ? "clamp(12rem, 30svh, 15rem)" : "clamp(9rem, calc(30svh - 3rem), 12rem)";
  const style = band === "short" ? ({ "--sky-band": short } as CSSProperties) : undefined;
  return (
    <div style={style} className="flex min-h-dvh flex-col bg-cream font-body text-ink [color-scheme:light]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:border-2 focus:border-navy focus:bg-cream-light focus:px-4 focus:py-3 focus:font-bold focus:text-navy"
      >
        Skip to content
      </a>
      <SkyBackdrop variant="band">
        <div className="flex min-h-dvh flex-col pt-16 sm:pt-[4.5rem]">
          <Navbar />
          {menu}
          <div id="main-content" className="flex w-full min-w-0 flex-1 flex-col">
            {children}
          </div>
        </div>
      </SkyBackdrop>
    </div>
  );
}

/**
 * A section's own links, up in the sky band under the navbar: cream lettering
 * and, optionally, the section's one main action as the poster's slanted button.
 */
export function SectionMenu({
  label,
  links,
  action,
  width = "max-w-6xl sm:px-8",
}: {
  label: string;
  links: readonly MenuLink[];
  action?: MenuLink;
  /** Lines the links up with the page below: its max width and side padding */
  width?: string;
}) {
  return (
    <nav aria-label={label} className="text-cream-light [text-shadow:0_1px_8px_rgb(31_62_128/0.5)]">
      <div className={`mx-auto flex w-full items-center gap-x-6 px-4 py-3 font-display text-xs font-semibold uppercase tracking-[0.14em] ${width}`}>
        {/* The open page is known in the browser, so the links come first */}
        <Suspense fallback={<SectionLinkList links={links} />}>
          <SectionLinks links={links} />
        </Suspense>
        {action && (
          <Link href={action.href} className="btn-slant ml-auto shrink-0 text-xs [text-shadow:none]">
            <span>{action.label}</span>
          </Link>
        )}
      </div>
    </nav>
  );
}
