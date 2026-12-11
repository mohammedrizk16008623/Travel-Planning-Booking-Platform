import "server-only";
import { cache } from "react";

import { serverApi } from "@/features/platform/server";
import type { User } from "@/features/platform/types";

import type { City, Country, FavouritePage, FavouriteType } from "./types";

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

/**
 * BON-02: the ids I have saved of one kind. The API has no "is this saved?"
 * route, so this reads my favourites list (10 a page) to the end.
 */
export async function savedIds(type: FavouriteType): Promise<Set<string>> {
  const ids = new Set<string>();
  for (let page = 1, pages = 1; page <= pages && page <= 50; page++) {
    const result = await serverApi<FavouritePage>(`/favourites?type=${type}&page=${page}`);
    result.items.forEach((item) => ids.add(item.id));
    pages = result.meta.totalPages;
  }
  return ids;
}
