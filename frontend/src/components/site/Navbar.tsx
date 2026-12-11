"use client";

// The site's top bar, as on the poster: the "contrail" wordmark on the left, a
// thin rule with a step in it running across, and the section links on the
// right. Over the hero's deep sky (or a page's own sky) it is cream over a
// soft fade of the sky's blue; once scrolled past `darkAfter` of the opening
// move, it turns solid Contrail pink (bg-magenta) with crisp cream lettering
// and a navy ink bottom rule so it reads cleanly across the clouds, world map,
// and editorial sections below.
import Link from "next/link";
import { useEffect, useState } from "react";

import { NotificationBell } from "@/features/notifications/NotificationBell";

const LINKS = [
  { href: "/#plan", label: "Plan" },
  { href: "/itineraries", label: "Trips" },
  { href: "/hotels", label: "Hotels" },
  { href: "/flight-bookings", label: "Flights" },
  { href: "/blog", label: "Stories" },
  { href: "/checkout", label: "Checkout" },
];

export default function Navbar({ darkAfter = 0.24 }: { darkAfter?: number }) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const pink = scrolled || open;

  useEffect(() => {
    let frame = 0;
    let sky: Element | null = null;
    let plan: HTMLElement | null = null;
    let planTop = 0;
    const locate = () => {
      sky = document.querySelector("[data-nav-sky]") ?? document.getElementById("checkout");
      plan = sky ? null : document.getElementById("plan");
      planTop = plan ? Math.max(1, plan.offsetTop) : 0;
      return plan;
    };
    const check = () => {
      frame = 0;
      if (sky && !sky.isConnected) locate();
      else if (plan && !plan.isConnected) locate();
      // A page's own sky (SkyBackdrop.tsx, or the checkout's): see-through
      // while the bar is over the upper part of it, pink once it scrolls away
      if (sky) {
        const box = sky.getBoundingClientRect();
        setScrolled(!(box.top < 36 && box.top + box.height * 0.55 > 72));
        return;
      }
      // The home page: pink a little way into the opening move. Any other
      // page has no sky behind the bar, so it is pink from the start
      setScrolled(!plan || window.scrollY > darkAfter * planTop);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    const onResize = () => {
      locate();
      schedule();
    };
    const initialPlan = locate();
    check();
    const observer = new ResizeObserver(onResize);
    if (initialPlan?.parentElement) observer.observe(initialPlan.parentElement);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", onResize);
    };
  }, [darkAfter]);

  const ink = pink ? "text-cream-light" : "text-cream";
  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-[background-color,border-color,box-shadow] duration-300 ${
        pink
          ? "border-b-[1.5px] border-navy bg-magenta shadow-[0_3px_0_rgb(35_42_77/0.18)]"
          : // over the hero sky: a fade of the sky's own blue, so the links read
            // when a drifting cloud passes behind them
            "border-b-[1.5px] border-transparent bg-linear-to-b from-sky-deep/90 via-sky-deep/55 to-transparent [text-shadow:0_1px_8px_rgb(31_62_128/0.55)]"
      }`}
    >
      <nav
        aria-label="Main"
        // Solid pink, the bar slims down so it doesn't compete with the page below
        className={`mx-auto flex max-w-[1680px] items-center gap-6 px-5 transition-[height] duration-300 sm:px-10 ${
          pink ? "h-12 sm:h-14" : "h-16 sm:h-[4.5rem]"
        }`}
      >
        <Link
          href="/"
          className={`font-display font-extrabold italic leading-none tracking-[-0.04em] transition-[color,font-size] duration-300 ${pink ? "text-[1.45rem] sm:text-[1.6rem]" : "text-[1.65rem] sm:text-[1.9rem]"} ${ink}`}
        >
          contrail
        </Link>

        {/* The poster's rule: level, a short step up, then level again */}
        <svg aria-hidden className={`hidden h-3 flex-1 lg:block ${pink ? "text-cream-light/70" : "text-cream/70"}`} viewBox="0 0 400 12" preserveAspectRatio="none">
          <path d="M0 10.5 H150 L168 1.5 H400" fill="none" stroke="currentColor" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
        </svg>

        <ul className="ml-auto hidden items-center gap-6 lg:flex xl:gap-10">
          {LINKS.map((l) => (
            <li key={l.href}>
              <a
                href={l.href}
                className={`font-display text-sm font-semibold uppercase tracking-[0.14em] transition-colors ${ink} ${
                  pink ? "hover:text-navy" : "hover:text-magenta"
                }`}
              >
                {l.label}
              </a>
            </li>
          ))}
          {/* GEN-01: unread notifications; renders nothing for guests */}
          <li>
            <NotificationBell ink={ink} hover={pink ? "hover:text-navy" : "hover:text-magenta"} />
          </li>
          <li>
            <Link
              href="/login"
              className={`rounded-full border px-4 py-1.5 font-display text-sm font-semibold transition-colors ${
                pink
                  ? "border-cream-light/85 bg-cream-light/10 text-cream-light hover:border-cream-light hover:bg-cream-light hover:text-navy"
                  : "border-cream/60 text-cream hover:border-cream hover:bg-cream hover:text-navy"
              }`}
            >
              Sign in
            </Link>
          </li>
        </ul>

        {/* Small screens: one button opens the same links */}
        <div className="ml-auto lg:hidden">
          <NotificationBell ink={ink} hover="" />
        </div>
        <button
          type="button"
          className={`grid size-10 place-items-center rounded-full lg:hidden ${ink}`}
          aria-expanded={open}
          aria-controls="mobile-menu"
          onClick={() => setOpen((o) => !o)}
        >
          <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
          <svg aria-hidden viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 8h16M4 16h11" />}
          </svg>
        </button>
      </nav>

      {open && (
        <div id="mobile-menu" className="border-b-[1.5px] border-navy bg-cream-light px-5 pb-6 pt-2 lg:hidden">
          <ul className="flex flex-col">
            {LINKS.map((l) => (
              <li key={l.href}>
                <a
                  href={l.href}
                  onClick={() => setOpen(false)}
                  className="block py-3 font-display text-lg font-bold uppercase italic tracking-wide text-navy"
                >
                  {l.label}
                </a>
              </li>
            ))}
            <li className="pt-3">
              <Link href="/login" className="btn-slant text-sm" onClick={() => setOpen(false)}>
                <span>Sign in</span>
              </Link>
            </li>
          </ul>
        </div>
      )}
    </header>
  );
}
