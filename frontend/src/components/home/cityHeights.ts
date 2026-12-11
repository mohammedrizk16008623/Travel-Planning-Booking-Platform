// Heights for the city view's buildings that have none on record (most of
// them outside Europe and North America): read off a picture of building
// heights measured from satellite images, one per city, where a pixel's
// brightness is the height there in metres. The pictures come from Google's
// Open Buildings 2.5D dataset (tools/map/build_heights.py); cities outside it
// have no picture, and their buildings keep the style's guess (cityStyle.ts).
import type { Map as MapLibre } from "maplibre-gl";
import type { BuildingFeatures } from "./cityBuildings";

const FOLDER = "/data/heights";
// Where a roof's height is read inside a footprint: up to this many points a side
const SAMPLES = 6;
// Metres between those points, about a pixel of the picture
const SAMPLE_EVERY = 8;
// A roof is as high as this share of the heights found in its footprint
// (near the top, since the picture blurs down towards a building's edges)
const ROOF_AT = 0.8;
// Nothing stands lower than this (metres)
const LOWEST = 3;
// A pixel under this (metres) is ground
const GROUND = 1.5;

type Index = Record<string, { box: [number, number, number, number]; usual: number } | null>;

export type Heights = {
  /** Metres at a place; 0 where the picture has no building; null outside the picture */
  at(lon: number, lat: number): number | null;
  /** The city's usual building height, for buildings beyond the picture */
  usual: number;
};

let index: Promise<Index> | null = null;

/** The city's height picture, or null if it has none */
export async function loadHeights(code: string): Promise<Heights | null> {
  try {
    index ??= fetch(`${FOLDER}/index.json`).then((res) => (res.ok ? res.json() : {}));
    const entry = (await index)[code];
    if (!entry) return null;
    const res = await fetch(`${FOLDER}/${code}.webp`);
    if (!res.ok) return null;
    const picture = await createImageBitmap(await res.blob());
    const { width, height } = picture;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext("2d", { willReadFrequently: true });
    if (!g) {
      picture.close();
      return null;
    }
    g.drawImage(picture, 0, 0);
    picture.close();
    const rgba = g.getImageData(0, 0, width, height).data;
    const metres = new Uint8Array(width * height);
    for (let i = 0; i < metres.length; i++) metres[i] = rgba[i * 4];
    const [west, south, east, north] = entry.box;
    return {
      usual: entry.usual,
      at(lon, lat) {
        const x = Math.floor(((lon - west) / (east - west)) * width);
        const y = Math.floor(((north - lat) / (north - south)) * height);
        return x < 0 || y < 0 || x >= width || y >= height ? null : metres[y * width + x];
      },
    };
  } catch {
    return null;
  }
}

type Ring = number[][];

/** Ground in the height picture at the footprint and in the surrounding pixels. */
export function hasClearGround(heights: Heights, lon: number, lat: number) {
  const north = SAMPLE_EVERY / 111_320;
  const east = north / Math.cos((lat * Math.PI) / 180);
  for (const x of [-1, 0, 1]) {
    for (const y of [-1, 0, 1]) {
      const height = heights.at(lon + x * east, lat + y * north);
      if (height === null || height > GROUND) return false;
    }
  }
  return true;
}

function inside(ring: Ring, x: number, y: number) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

// A footprint's roof height from the picture: null if the picture shows no building in it
function roof(ring: Ring, heights: Heights): number | null {
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  for (const [x, y] of ring) {
    west = Math.min(west, x);
    east = Math.max(east, x);
    south = Math.min(south, y);
    north = Math.max(north, y);
  }
  const perMetre = 1 / 111_320;
  const across = Math.max(1, Math.min(SAMPLES, Math.ceil(((east - west) * Math.cos((south * Math.PI) / 180)) / perMetre / SAMPLE_EVERY)));
  const up = Math.max(1, Math.min(SAMPLES, Math.ceil((north - south) / perMetre / SAMPLE_EVERY)));
  const found: number[] = [];
  let beyond = false;
  for (let i = 0; i < across; i++) {
    for (let j = 0; j < up; j++) {
      const x = west + ((i + 0.5) / across) * (east - west);
      const y = south + ((j + 0.5) / up) * (north - south);
      // A footprint too thin to catch a point still gets its middle read
      if (across * up > 1 && !inside(ring, x, y)) continue;
      const h = heights.at(x, y);
      if (h === null) beyond = true;
      else if (h > GROUND) found.push(h);
    }
  }
  if (!found.length) return beyond ? heights.usual : null;
  found.sort((a, b) => a - b);
  return Math.max(LOWEST, found[Math.min(found.length - 1, Math.floor(found.length * ROOF_AT))]);
}

/**
 * Gives every loaded building with no height on record the one the picture
 * shows (as the feature state `h`, which the style reads). `done` keeps the
 * buildings already seen, so calling this again after the map moves only
 * does the new ones.
 */
export function* measure(map: MapLibre, heights: Heights, source: string, layers: BuildingFeatures[], done: Set<string | number>) {
  let visited = 0;
  for (const { layer: sourceLayer, features } of layers) {
    for (const f of features) {
      if (++visited % 64 === 0) yield;
      const id = f.id;
      if (id === undefined || done.has(id)) continue;
      done.add(id);
      if (f.properties.height != null || f.properties.num_floors != null) continue;
      const g = f.geometry;
      const rings: Ring[] = g.type === "Polygon" ? [g.coordinates[0]] : g.type === "MultiPolygon" ? g.coordinates.map((p) => p[0]) : [];
      let h: number | null = null;
      for (const ring of rings) {
        const r = roof(ring, heights);
        if (r !== null) h = Math.max(h ?? 0, r);
      }
      if (h !== null) map.setFeatureState({ source, sourceLayer, id }, { h });
    }
  }
}
