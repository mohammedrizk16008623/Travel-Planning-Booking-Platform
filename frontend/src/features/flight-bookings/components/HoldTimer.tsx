"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ui } from "../ui";

/** The backend holds seats for 10 minutes (HOLD_MINUTES) */
const HOLD_MS = 10 * 60_000;

/**
 * FLT-22: the seats are held for 10 minutes. Counts down to the backend's
 * holdExpiresAt and reloads the page from the server when it runs out, so
 * the page shows the backend's own Expired state.
 */
export function HoldTimer({ expiresAt }: { expiresAt: string }) {
  const router = useRouter();
  const [now, setNow] = useState<number | null>(null);
  const reloaded = useRef(false);
  const end = new Date(expiresAt).getTime();

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, 1_000);
    return () => clearInterval(id);
  }, []);

  const left = now === null ? null : Math.max(0, end - now);
  useEffect(() => {
    if (left === 0 && !reloaded.current) {
      reloaded.current = true;
      const id = setTimeout(() => router.refresh(), 1_500);
      return () => clearTimeout(id);
    }
  }, [left, router]);

  if (left === null) return <p className={ui.note}>Your seats are held for 10 minutes.</p>;
  const minutes = Math.floor(left / 60_000);
  const seconds = Math.floor((left % 60_000) / 1_000);
  const urgent = left < 120_000;

  const share = left / HOLD_MS;
  const ring = 2 * Math.PI * 17;

  return (
    <div
      role="timer"
      aria-live={urgent ? "polite" : "off"}
      className={`flex items-center gap-4 border-[1.5px] px-4 py-3 transition-colors ${urgent ? "border-magenta bg-magenta/10" : "border-navy bg-cream-light"}`}
    >
      <svg viewBox="0 0 40 40" className="size-11 shrink-0 -rotate-90" aria-hidden>
        <circle cx="20" cy="20" r="17" fill="none" stroke="var(--color-navy)" strokeOpacity="0.15" strokeWidth="4" />
        <circle
          cx="20"
          cy="20"
          r="17"
          fill="none"
          stroke={urgent ? "var(--color-magenta)" : "var(--color-navy)"}
          strokeWidth="4"
          strokeDasharray={ring}
          strokeDashoffset={ring * (1 - share)}
          className="transition-[stroke-dashoffset] duration-1000 ease-linear"
        />
      </svg>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-navy">{left === 0 ? "The hold has run out. The seats go back on sale." : "Your seats are held"}</p>
        <p className="text-xs text-navy/60">{left === 0 ? "Start again from the flight." : urgent ? "Under two minutes left: finish soon." : "Nobody else can take them until the timer ends."}</p>
      </div>
      <p className={`font-display text-3xl font-extrabold italic tabular-nums tracking-[-0.03em] ${urgent ? "animate-pulse text-magenta-deep" : "text-navy"}`}>
        {minutes}:{seconds.toString().padStart(2, "0")}
      </p>
    </div>
  );
}
