import "server-only";

import Link from "next/link";
import type { ReactNode } from "react";

import { ApiError, errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";
import { ui } from "../ui";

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
        <p className={ui.kicker}>Hotel moderator workspace</p>
        <h1 className={ui.title}>{hotel ? hotel.name : "Your hotel"}</h1>
        <p className="mt-2 text-navy/75">{title}</p>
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
  const links = TABS.map(([path, label]) => ({ path: path as string, href: `/account/hotel${path}`, label: label as string }));
  if (hotelId) {
    links.splice(3, 0,
      { path: "/reservations", href: `/hotels/${hotelId}/reservations`, label: "Reservations" },
      { path: "/reviews", href: `/hotels/${hotelId}/reviews`, label: "Reviews" });
  }
  return (
    <nav aria-label="Hotel workspace" className="flex flex-wrap gap-2 border-b-[1.5px] border-navy/20 pb-4">
      {links.map(({ path, href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={path === active ? "page" : undefined}
          className={path === active ? ui.active : ui.secondary}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

/** The tabs on a page that only knows it is the moderator's: finds their hotel first. */
export async function MyHotelTabs({ active }: { active: string }) {
  const hotel = await serverApi<ManagedHotel>("/hotels/mine").catch(() => null);
  return <HotelTabs active={active} hotelId={hotel?._id} />;
}
