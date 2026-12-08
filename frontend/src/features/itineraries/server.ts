import "server-only";
import { cache } from "react";

import { serverApi } from "@/features/platform/server";
import type { User } from "@/features/platform/types";

import type { City, Country } from "./types";

/** The seeded countries and cities, once per request */
export const loadReference = cache(async () => {
  const [countries, cities] = await Promise.all([
    serverApi<Country[]>("/countries"),
    serverApi<City[]>("/cities"),
  ]);
  return { countries, cities };
});

export type Reference = Awaited<ReturnType<typeof loadReference>>;

/** The signed-in user, or null for a guest (public pages never redirect) */
export const optionalUser = cache(async (): Promise<User | null> => {
  try {
    return await serverApi<User>("/auth/me");
  } catch {
    return null;
  }
});
