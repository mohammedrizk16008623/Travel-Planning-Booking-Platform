"use client";

// Who is signed in, for the navbar's own links (GET /api/auth/me). Asked once
// per page load and shared by every navbar on it: signing in and out both
// reload the page, so the answer never goes stale in between. Guests get
// null; nothing here sends anyone to the login page.
import { useEffect, useState } from "react";

import { refreshSession } from "@/features/platform/client";
import type { Role } from "@/features/platform/types";

export type NavUser = { name: string; role: Role };
export type NavLink = { href: string; label: string };

let pending: Promise<NavUser | null> | undefined;

async function load(): Promise<NavUser | null> {
  const get = () => fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" });
  let response = await get();
  if (response.status === 401 && (await refreshSession().catch(() => false))) response = await get();
  if (!response.ok) return null;
  const user = (await response.json()) as NavUser;
  return { name: user.name, role: user.role };
}

/** undefined while asking, null for a guest */
export function useNavUser(): NavUser | null | undefined {
  const [user, setUser] = useState<NavUser | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    pending ??= load().catch(() => null);
    void pending.then((value) => {
      if (alive) setUser(value);
    });
    return () => {
      alive = false;
    };
  }, []);
  return user;
}

/** The signed-in person's own places, by role */
export function ownLinks(role: Role): NavLink[] {
  if (role === "airline_moderator") return [{ href: "/account/airline", label: "Airline workspace" }];
  if (role === "hotel_moderator") return [{ href: "/account/hotel", label: "Hotel workspace" }];
  if (role === "admin") return [{ href: "/admin", label: "Admin" }];
  return [
    { href: "/flight-bookings", label: "My flights" },
    { href: "/hotel-bookings", label: "My stays" },
    { href: "/itineraries", label: "My trips" },
  ];
}
