import "server-only";

import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { ApiError, errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";

import type { MyAirline } from "../types";
import "../components/motion.css";
import { ui } from "../ui";

const TABS = [
  ["", "Flights"],
  ["/policy", "Cancellation policy"],
  ["/settings", "Account"],
] as const;

/** The airline moderator workspace frame: heading, tabs and the assigned airline (ACC-13). */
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
    <div className="flex flex-col gap-6">
      <div className="rise-in relative overflow-hidden border-[1.5px] border-navy shadow-[0.5rem_0.5rem_0_var(--color-navy)]">
        <Image src="/art/flights/tower.webp" alt="" width={1600} height={533} priority className="h-40 w-full object-cover object-[30%_60%] sm:h-56" />
        <div className="absolute bottom-3 left-3 max-w-[calc(100%-1.5rem)] border-[1.5px] border-navy bg-cream-light px-4 py-3 shadow-[0.3rem_0.3rem_0_var(--color-magenta)] sm:bottom-5 sm:left-5">
          <p className={ui.kicker}>Airline moderator workspace</p>
          <h1 className="font-display text-2xl font-extrabold italic tracking-[-0.035em] text-navy sm:text-3xl">
            {airline ? airline.name : "Your airline"}
            {airline && <span className="ml-3 align-middle font-body text-sm font-bold not-italic tracking-[0.14em] text-navy/50">{airline.code}</span>}
          </h1>
          <p className="text-sm text-navy/70">{title}</p>
        </div>
      </div>
      <AirlineTabs active={tab} />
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
    <nav aria-label="Airline workspace" className="flex flex-wrap gap-2 border-b-[1.5px] border-navy/20 pb-4">
      {TABS.map(([path, label]) => (
        <Link key={path} href={`/account/airline${path}`} aria-current={path === active ? "page" : undefined} className={path === active ? ui.active : ui.secondary}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
