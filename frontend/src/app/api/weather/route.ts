// The weather the home page's map shows: the wind and the cloud cover right
// now, on a coarse grid over the whole world, from Open-Meteo (open-meteo.com,
// free, no key). One request for every point of the grid, kept for three
// hours and shared by every visitor, so the page itself never calls the
// weather service.
//
// The map (WorldMap.tsx) falls back to its own model of the prevailing winds
// when this has nothing to give (503).
import { cacheLife } from "next/cache";

// The grid: every STEP_LON degrees round the world from -180, and every
// STEP_LAT degrees from SOUTH to NORTH
const STEP_LON = 20;
const STEP_LAT = 12.5;
const SOUTH = -62.5;
const NORTH = 75;
const COLS = 360 / STEP_LON;
const ROWS = Math.round((NORTH - SOUTH) / STEP_LAT) + 1;

export type Weather = {
  /** When it was read (ISO) */
  at: string;
  west: number;
  south: number;
  stepLon: number;
  stepLat: number;
  cols: number;
  rows: number;
  /** Row by row from the south-west: the wind to the east and to the north
   * (m/s, 10 m above ground) and the cloud cover (0..100) */
  u: number[];
  v: number[];
  cloud: number[];
};

type Reading = { current?: { wind_speed_10m?: number; wind_direction_10m?: number; cloud_cover?: number } };

async function read(): Promise<Weather> {
  "use cache";
  cacheLife({ stale: 3600, revalidate: 10800, expire: 86400 });
  const lats: number[] = [];
  const lons: number[] = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      lats.push(SOUTH + r * STEP_LAT);
      lons.push(-180 + c * STEP_LON);
    }
  }
  const url =
    "https://api.open-meteo.com/v1/forecast?current=wind_speed_10m,wind_direction_10m,cloud_cover&wind_speed_unit=ms" +
    `&latitude=${lats.join(",")}&longitude=${lons.join(",")}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`weather: ${res.status}`);
  const all = (await res.json()) as Reading[];
  if (!Array.isArray(all) || all.length !== lats.length) throw new Error("weather: unexpected answer");
  const u: number[] = [];
  const v: number[] = [];
  const cloud: number[] = [];
  for (const { current } of all) {
    const speed = current?.wind_speed_10m ?? 0;
    // The direction is where the wind comes from, clockwise from north
    const from = ((current?.wind_direction_10m ?? 0) * Math.PI) / 180;
    u.push(Math.round(-speed * Math.sin(from) * 10) / 10);
    v.push(Math.round(-speed * Math.cos(from) * 10) / 10);
    cloud.push(Math.round(current?.cloud_cover ?? 0));
  }
  return { at: new Date().toISOString(), west: -180, south: SOUTH, stepLon: STEP_LON, stepLat: STEP_LAT, cols: COLS, rows: ROWS, u, v, cloud };
}

export async function GET() {
  try {
    return Response.json(await read());
  } catch {
    return Response.json({ error: "The weather service did not answer" }, { status: 503 });
  }
}
