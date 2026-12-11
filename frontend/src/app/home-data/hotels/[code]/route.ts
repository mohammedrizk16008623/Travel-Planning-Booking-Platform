// The places to stay in one city and their rooms for a search, for the city
// view (components/home/CityView.tsx):
//
//   GET /home-data/hotels/CAI?checkIn=2026-12-01&checkOut=2026-12-04&guests=2&rooms=1
//
// The places come from the snapshot in data/hotels/{CODE}.json (OpenStreetMap,
// built by tools/map/build_hotels.mjs). A city without one is read live from
// Overpass, once a day for every visitor. The rooms are made up for now (see
// data/hotels.ts).
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { NextRequest } from "next/server";
import { cacheLife } from "next/cache";
import { airportByCode } from "@/data/airports";
import { roomsFor, tidySearch, nightsOf, type CityStays, type Place, type PlaceKind } from "@/data/hotels";

type Snapshot = { code: string; city: string; country: string; centre: { lat: number; lon: number }; hotels: Place[] };

const UA = "contrail-student-project/0.1 (course demo)";
const KINDS: PlaceKind[] = ["hotel", "hostel", "guest_house", "motel", "apartment"];

async function fromFile(code: string): Promise<Snapshot | null> {
  try {
    return JSON.parse(await readFile(join(process.cwd(), "data", "hotels", `${code}.json`), "utf8")) as Snapshot;
  } catch {
    return null;
  }
}

type Element = { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> };

async function fromOverpass(code: string): Promise<Snapshot> {
  "use cache";
  cacheLife("days");
  const airport = airportByCode(code);
  if (!airport) throw new Error("no such city");
  const { lat, lon } = airport;
  const q = `[out:json][timeout:25];nwr["tourism"~"^(${KINDS.join("|")})$"]["name"](around:5000,${lat},${lon});out center tags 200;`;
  const res = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded" },
    body: "data=" + encodeURIComponent(q),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`overpass ${res.status}`);
  const elements = ((await res.json()) as { elements?: Element[] }).elements ?? [];
  const hotels: Place[] = [];
  for (const e of elements) {
    const t = e.tags ?? {};
    const at = e.center ?? (e.lat != null && e.lon != null ? { lat: e.lat, lon: e.lon } : null);
    const name = (t["name:en"] || t.name || "").trim();
    if (!at || !name) continue;
    const stars = parseInt(t.stars, 10);
    hotels.push({
      id: `${e.type[0]}${e.id}`,
      name,
      kind: t.tourism as PlaceKind,
      ...(stars >= 1 && stars <= 7 ? { stars: Math.min(stars, 5) } : {}),
      lat: at.lat,
      lon: at.lon,
    });
  }
  return { code, city: airport.city, country: airport.country, centre: { lat, lon }, hotels: hotels.slice(0, 160) };
}

export async function GET(request: NextRequest, ctx: RouteContext<"/home-data/hotels/[code]">) {
  const code = (await ctx.params).code.toUpperCase();
  if (!/^[A-Z]{3}$/.test(code) || !airportByCode(code)) {
    return Response.json({ error: "No such city" }, { status: 404 });
  }
  const q = request.nextUrl.searchParams;
  const search = tidySearch({ checkIn: q.get("checkIn"), checkOut: q.get("checkOut"), guests: q.get("guests"), rooms: q.get("rooms") });

  let snapshot = await fromFile(code);
  let source: CityStays["source"] = "snapshot";
  if (!snapshot) {
    try {
      snapshot = await fromOverpass(code);
      source = "overpass";
    } catch {
      return Response.json({ error: "The map service did not answer. Try again in a minute." }, { status: 503 });
    }
  }

  const stays = snapshot.hotels.map((place) => roomsFor(place, snapshot.country, search));
  const body: CityStays = {
    code,
    city: snapshot.city,
    country: snapshot.country,
    centre: snapshot.centre,
    currency: "USD",
    nights: nightsOf(search),
    search,
    source,
    inventory: "demo",
    stays,
  };
  return Response.json(body);
}
