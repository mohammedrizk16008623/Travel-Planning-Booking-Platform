import "server-only";

import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { ApiError, errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";

import "../components/motion.css";
import "../components/poster2d.css";
import type { MyAirline } from "../types";
import { ui } from "../ui";

const TABS = [
  ["", "Flights"],
  ["/policy", "Cancellation policy"],
  ["/settings", "Account"],
] as const;

/** The airline moderator workspace frame: tower apron banner, tarmac ribbon, and console tabs (ACC-13). */
export async function AirlineWorkspace({ tab, path = tab, title, children }: {
  tab: (typeof TABS)[number][0];
  /** The page's own path under /account/airline, for coming back after sign-in */
  path?: string;
  title: string;
  children: (airline: MyAirline) => ReactNode;
}) {
  await requireUser(`/account/airline${path}`, ["airline_moderator"]);
  let airline: MyAirline | null = null;
  let problem: string | null = null;
  try {
    airline = await serverApi<MyAirline>("/airlines/mine");
  } catch (error) {
    problem =
      error instanceof ApiError && error.status === 404
        ? "No airline is assigned to your account yet. Ask an administrator to link your account to an airline."
        : errorMessage(error);
  }

  return (
    <div className="flex flex-col gap-7">
      <div className="rise-in ribbon-pause">
        <div className="relative overflow-hidden border-[1.5px] border-navy bg-cream-light shadow-[0.55rem_0.55rem_0_var(--color-navy)]">
          <div className="relative">
            <Image
              src="/art/flights/tower.webp"
              alt=""
              width={1600}
              height={533}
              priority
              className="h-44 w-full object-cover object-[30%_60%] sm:h-56"
            />
            <div className="absolute bottom-3 left-3 max-w-[calc(100%-1.5rem)] border-[1.5px] border-navy bg-cream-light px-4 py-3 shadow-[0.35rem_0.35rem_0_var(--color-magenta)] sm:bottom-5 sm:left-5 sm:px-5 sm:py-3.5">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h1 className="font-display text-2xl font-extrabold italic leading-none tracking-[-0.035em] text-navy sm:text-3xl">
                  {airline ? airline.name : "Your airline"}
                </h1>
                {airline && (
                  <span className="border-[1.5px] border-navy bg-cream px-2 py-0.5 font-display text-xs font-extrabold italic tracking-wider text-navy">
                    {airline.code}
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-sm text-navy/80">{title}</p>
            </div>
          </div>
          <div aria-hidden className="ribbon-tarmac border-t-[1.5px] border-navy" />
        </div>
        <div className="mt-6">
          <AirlineTabs active={tab} />
        </div>
      </div>

      {airline && !airline.isActive && (
        <p role="status" className={ui.error}>
          An administrator has deactivated this airline. Its flights are hidden from search and take no new bookings; confirmed bookings stay valid.
        </p>
      )}
      {problem ? <p role="alert" className={ui.error}>{problem}</p> : airline && children(airline)}
    </div>
  );
}

export function AirlineTabs({ active }: { active: string }) {
  return (
    <nav aria-label="Airline workspace" className="gate-tabs border-b-[1.5px] border-navy">
      {TABS.map(([path, label]) => (
        <Link key={path} href={`/account/airline${path}`} aria-current={path === active ? "page" : undefined} className="gate-tab">
          {label}
        </Link>
      ))}
    </nav>
  );
}
