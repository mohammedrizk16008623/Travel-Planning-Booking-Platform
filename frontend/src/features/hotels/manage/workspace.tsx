import "server-only";

import Link from "next/link";
import type { ReactNode } from "react";

import { ApiError, errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";
import { ui } from "@/features/platform/ui";

import type { ManagedHotel } from "../types";

const TABS = [
  ["", "Overview"],
  ["/rooms", "Rooms & dates"],
  ["/calendar", "Room status"],
  ["/settings", "Account"],
] as const;

/** The hotel moderator workspace frame: heading, tabs and the assigned hotel. */
export async function HotelWorkspace({ tab, title, children }: {
  tab: (typeof TABS)[number][0];
  title: string;
  children: (hotel: ManagedHotel) => ReactNode;
}) {
  await requireUser(`/account/hotel${tab}`, ["hotel_moderator"]);
  let hotel: ManagedHotel | null = null;
  let problem: string | null = null;
  try {
    hotel = await serverApi<ManagedHotel>("/hotels/mine");
  } catch (error) {
    problem = error instanceof ApiError && error.status === 404
      ? "No hotel is assigned to your account yet. Ask an administrator to link your account to a hotel."
      : errorMessage(error);
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="mb-2 text-xs font-bold uppercase tracking-widest text-sky-800">Hotel moderator workspace</p>
        <h1 className={ui.title}>{hotel ? hotel.name : "Your hotel"}</h1>
        <p className="mt-2 text-slate-600">{title}</p>
      </div>
      <HotelTabs active={tab} hotelId={hotel?._id} />
      {hotel && !hotel.isActive && (
        <p role="status" className={ui.error}>An administrator has deactivated this hotel. It is hidden from search and can&apos;t take new bookings; existing confirmed bookings stay valid.</p>
      )}
      {problem ? <p role="alert" className={ui.error}>{problem}</p> : hotel && children(hotel)}
    </div>
  );
}

export function HotelTabs({ active, hotelId }: { active: string; hotelId?: string }) {
  const links: [string, string][] = TABS.map(([path, label]) => [`/account/hotel${path}`, label]);
  if (hotelId) {
    links.splice(3, 0, [`/hotels/${hotelId}/reservations`, "Reservations"], [`/hotels/${hotelId}/reviews`, "Reviews"]);
  }
  return (
    <nav aria-label="Hotel workspace" className="flex flex-wrap gap-2 border-b border-slate-200 pb-4">
      {links.map(([href, label]) => (
        <Link
          key={href}
          href={href}
          aria-current={href === `/account/hotel${active}` ? "page" : undefined}
          className={href === `/account/hotel${active}` ? ui.button : ui.secondary}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
