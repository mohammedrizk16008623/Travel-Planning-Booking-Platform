"use client";

import "@/features/flight-bookings/components/poster2d.css";

import Link from "next/link";
import { useEffect, useState } from "react";

import { refreshSession } from "@/features/platform/client";

const EVERY_MS = 60_000;
/** After a refresh fails (a guest), wait this long before trying it again. */
const REFRESH_PAUSE_MS = 5 * 60_000;
/** ACC-06: the bell only renews a session the user used this recently. */
const ACTIVE_MS = 25 * 60_000;
let refreshFailedAt = 0;
let lastInputAt = Date.now();

/**
 * GEN-01: the unread count in the navbar (GET /api/notifications/unread-count).
 * Guests see nothing: a 401 tries the refresh cookie once, then waits five
 * minutes before trying it again, and never sends anyone to the login page.
 * ACC-06: the poll is not activity (the backend marks unread-count passive),
 * and the bell renews the session only after a click or key press in the
 * last 25 minutes, so an idle open tab still signs out after 30 minutes.
 * Counts again every minute, when the tab comes back into view, and when
 * the notifications page says it changed something. (No usePathname: it
 * would block prerendering of every page under cacheComponents.)
 */
export function NotificationBell({ ink, hover }: { ink: string; hover: string }) {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    const input = () => {
      lastInputAt = Date.now();
    };
    window.addEventListener("pointerdown", input, { passive: true });
    window.addEventListener("keydown", input);
    const load = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const get = () => fetch("/api/notifications/unread-count", { credentials: "same-origin", cache: "no-store" });
        let response = await get();
        const recentlyUsed = Date.now() - lastInputAt < ACTIVE_MS;
        if (response.status === 401 && recentlyUsed && Date.now() - refreshFailedAt > REFRESH_PAUSE_MS) {
          if (await refreshSession().catch(() => false)) response = await get();
          else refreshFailedAt = Date.now();
        }
        if (!alive) return;
        if (!response.ok) return setCount(null);
        const body = (await response.json()) as { unreadCount: number };
        setCount(body.unreadCount);
      } catch {
        if (alive) setCount(null);
      }
    };
    void load();
    const id = setInterval(load, EVERY_MS);
    document.addEventListener("visibilitychange", load);
    window.addEventListener("notifications:changed", load);
    return () => {
      alive = false;
      clearInterval(id);
      window.removeEventListener("pointerdown", input);
      window.removeEventListener("keydown", input);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("notifications:changed", load);
    };
  }, []);

  if (count === null) return null;
  return (
    <Link
      href="/notifications"
      className={`bell-chime relative grid size-10 place-items-center transition-colors ${ink} ${hover}`}
      aria-label={count ? `Notifications, ${count} unread` : "Notifications"}
    >
      <svg aria-hidden viewBox="0 0 24 24" className="size-[1.35rem]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
        <path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 1.5h-15z" />
        <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
      </svg>
      {count > 0 && (
        <span className="absolute -right-0.5 top-0.5 grid min-w-5 place-items-center border-[1.5px] border-navy bg-cream-light px-1 font-display text-[0.65rem] font-extrabold not-italic leading-4 tabular-nums text-navy shadow-[2px_2px_0_var(--color-magenta)]">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
