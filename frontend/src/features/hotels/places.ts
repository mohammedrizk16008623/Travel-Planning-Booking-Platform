import "server-only";

import { loadReference } from "@/features/itineraries/server";

import type { PlaceCity } from "./format";

/** GEN-12: the seeded cities and countries, so a city added to the official data appears everywhere. */
export async function loadPlaces() {
  const { cities, countries } = await loadReference();
  const countryNames = new Map(countries.map((country) => [country.code, country.name]));
  const cityNames = new Map(cities.map((city) => [city.id, city.name]));
  const country = (code: string) => countryNames.get(code) ?? code;
  const list: PlaceCity[] = cities
    .map((city) => ({ ...city, country: country(city.countryCode) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const withCities = new Set(cities.map((city) => city.countryCode));
  return {
    cities: list,
    countries: countries.filter((item) => withCities.has(item.code)),
    city: (id: string) => cityNames.get(id) ?? id.replaceAll("_", " "),
    country,
  };
}
