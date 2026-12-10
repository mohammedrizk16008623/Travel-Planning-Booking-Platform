// The photo view's colours. With the satellite picture on the ground, a
// building drawn in the map's own creams would sit on it like a model on a
// photograph, so each building is painted from the picture instead: the
// colour the picture has across its footprint becomes its roof, and a paler,
// greyer shade of that its walls. The style reads both as feature states
// (cityStyle.ts).
//
// The picture is read from the same tiles the map shows (Esri World Imagery),
// at one fixed zoom, a tile at a time as buildings come into view.
import type { BuildingFeatures } from "./cityBuildings";
import { SATELLITE } from "./cityStyle";

// The zoom the colours are read at: a pixel is about 2 m, enough for a roof
const ZOOM = 16;
const SIDE = 256;
// The most tiles kept (each is 256 KB once opened)
const TILES_KEPT = 110;
// Points read across a footprint, each way
const SAMPLES = 3;
// How far the walls go from the roof's colour towards plain stone
const WALL_MIX = 0.55;
const STONE = [222, 212, 198];

type Ring = number[][];
const tiles = new Map<string, Promise<Uint8ClampedArray | null>>();

function tile(x: number, y: number) {
  const key = `${x}/${y}`;
  let got = tiles.get(key);
  if (!got) {
    // The oldest tile makes room (buildings still waiting on it keep their copy)
    if (tiles.size >= TILES_KEPT) tiles.delete(tiles.keys().next().value!);
    got = fetch(SATELLITE.replace("{z}", String(ZOOM)).replace("{y}", String(y)).replace("{x}", String(x)))
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error("no tile"))))
      .then((blob) => createImageBitmap(blob))
      .then((picture) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = SIDE;
        const g = canvas.getContext("2d", { willReadFrequently: true });
        if (!g) return null;
        g.drawImage(picture, 0, 0, SIDE, SIDE);
        picture.close();
        return g.getImageData(0, 0, SIDE, SIDE).data;
      })
      .catch(() => null);
    tiles.set(key, got);
  }
  return got;
}

// Where a place falls: its tile, and the pixel in it
function pixel(lon: number, lat: number) {
  const n = 2 ** ZOOM;
  const fx = ((lon + 180) / 360) * n;
  const fy = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  return { x, y, at: (Math.min(SIDE - 1, Math.floor((fy - y) * SIDE)) * SIDE + Math.min(SIDE - 1, Math.floor((fx - x) * SIDE))) * 4 };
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

// The points a footprint is read at: a grid across it, kept where it falls inside
function points(ring: Ring) {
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
  const out: [number, number][] = [];
  for (let i = 0; i < SAMPLES; i++) {
    for (let j = 0; j < SAMPLES; j++) {
      const x = west + ((i + 0.5) / SAMPLES) * (east - west);
      const y = south + ((j + 0.5) / SAMPLES) * (north - south);
      if (inside(ring, x, y)) out.push([x, y]);
    }
  }
  return out.length ? out : [[(west + east) / 2, (south + north) / 2] as [number, number]];
}

const rgb = (c: number[]) => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;

/**
 * Gives every loaded building the picture's colours (the feature states
 * `roof` and `wall`). `done` keeps the buildings already painted, so calling
 * this again after the map moves only does the new ones. `still` says
 * whether the map this was started for is still there.
 */
export function* paintFromPhoto(
  layers: BuildingFeatures[],
  done: Set<string | number>,
  still: () => boolean,
  paint: (id: string | number, layer: string, colors: { roof: string; wall: string }) => void,
) {
  let visited = 0;
  for (const { layer, features } of layers) {
    for (const f of features) {
      if (++visited % 64 === 0) yield;
      const id = f.id;
      if (id === undefined || done.has(id)) continue;
      const g = f.geometry;
      const ring: Ring | undefined = g.type === "Polygon" ? g.coordinates[0] : g.type === "MultiPolygon" ? g.coordinates[0][0] : undefined;
      if (!ring) continue;
      const at = points(ring).map(([x, y]) => pixel(x, y));
      const waits = at.map((p) => tile(p.x, p.y));
      done.add(id);
      Promise.all(waits).then((data) => {
        if (!still()) return;
        // The middle colour of those read, by brightness, so one point on a
        // shadow or a neighbour's wall does not tip it
        const read = data.flatMap((d, i) => (d ? [[d[at[i].at], d[at[i].at + 1], d[at[i].at + 2]]] : []));
        if (!read.length) return;
        read.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
        const roof = read[Math.floor(read.length / 2)];
        const wall = roof.map((c, i) => c + (STONE[i] - c) * WALL_MIX);
        paint(id, layer, { roof: rgb(roof), wall: rgb(wall) });
      });
    }
  }
}
