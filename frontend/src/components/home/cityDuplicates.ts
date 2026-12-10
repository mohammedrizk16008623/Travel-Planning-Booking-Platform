// Overture's buildings are not always drawn cleanly. Where two of them put
// walls in almost the same place, the screen cannot tell which is in front
// and the walls come out in stripes. This finds the ways that happens and
// sets feature states the style reads (cityStyle.ts):
//
// - One building held twice: two records of almost the same footprint and
//   height, often from different sources (an OpenStreetMap outline and one
//   traced from satellite pictures, say). The better record is kept; the
//   other gets `gone`.
// - A building drawn whole and also in parts, without being marked so: the
//   whole gets `gone`.
// - One footprint inside another, both from the ground up (a tower drawn
//   inside its podium): the inner one starts on the outer one's roof (`rest`),
//   or, if it is no taller, it gets `gone`, as it could not be seen anyway.
// - A building whose parts do not add up, leaving some floating with nothing
//   under them (the Ministry of Foreign Affairs in Cairo comes as 20 m slats
//   with a box at 120 m and no tower between). It is drawn `whole` instead,
//   and its parts get `gone`.
// - A tiny automated detection far from other roofs on clear ground gets
//   `gone`, including its shadow.
import type { Map as MapLibre } from "maplibre-gl";
import type { BuildingFeatures } from "./cityBuildings";
import { hasClearGround, type Heights } from "./cityHeights";

type Ring = number[][];
type Id = string | number;
type Bounds = [number, number, number, number];
type Tile = { x: number; y: number; z: number };
type Solid = {
  id: Id;
  key: string;
  layer: string;
  /** The building it belongs to: its own id, or for a part its building's */
  whole: Id;
  /** Each polygon as its outline and holes */
  polys: Ring[][];
  box: Bounds;
  /** Source tile of a possible automated footprint detection. */
  detectionTile?: Tile;
  base: number;
  /** Infinity when neither a height nor storeys are on record */
  top: number;
  /** Which of two copies to keep: the higher wins */
  rank: [number, number];
};
type State = { gone: boolean; whole: boolean; rest: number };
export type Tidied = Map<string, { layer: string; id: Id; state: State }>;

const STOREY = 3.2;
// Two footprints are copies when each has at least this share of itself in the other
const COPY = 0.75;
// and their heights, where both are on record, are this close (the lower over
// the higher); a tower on a podium of nearly its size is not a copy of it
const AGREE = 0.6;
// One footprint stands inside another when this share of it is in the other
const INSIDE = 0.9;
// Points a side, laid over a footprint to measure how much of it is in another
const SAMPLES = 10;
// Map cells (degrees, about 100 m) for finding a footprint's neighbours
const CELL = 0.001;
// A part starting this high (metres) needs something to stand on
const FLOAT = 10;
// and stands on a part next to it that reaches this close to its base
const GAP = 3;
const TINY_AREA_M2 = 20;
const MAX_TINY_SPAN_M = 10;
const BUILDING_CLEARANCE_M = 16;
const METRES_PER_DEGREE = 111_320;

// Even-odd over a polygon's outline and holes
function inPoly(poly: Ring[], x: number, y: number) {
  let hit = false;
  for (const ring of poly) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
  }
  return hit;
}

// Tiles overlap a little at their edges, so a building's pieces may too: a point is in it if in any piece
const within = (s: Solid, x: number, y: number) => s.polys.some((p) => inPoly(p, x, y));
const boxArea = (b: number[]) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);

// The share of a's footprint that lies in b's
function share(a: Solid, b: Solid) {
  let mine = 0;
  let both = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const x = a.box[0] + ((i + 0.5) / SAMPLES) * (a.box[2] - a.box[0]);
    for (let j = 0; j < SAMPLES; j++) {
      const y = a.box[1] + ((j + 0.5) / SAMPLES) * (a.box[3] - a.box[1]);
      if (!within(a, x, y)) continue;
      mine++;
      if (within(b, x, y)) both++;
    }
  }
  return mine ? both / mine : 0;
}

// Whether two footprints touch, near enough (a sky bridge rests on its towers' edges)
function touch(a: Bounds, b: Bounds) {
  const slack = 2e-6;
  return Math.min(a[2], b[2]) - Math.max(a[0], b[0]) >= -slack &&
    Math.min(a[3], b[3]) - Math.max(a[1], b[1]) >= -slack;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

// Footprints by map cell, for finding a footprint's neighbours
function* grid(solids: Iterable<Solid>) {
  const cells = new Map<string, Solid[]>();
  let added = 0;
  for (const s of solids) {
    if (++added % 128 === 0) yield;
    for (let cx = Math.floor(s.box[0] / CELL); cx <= Math.floor(s.box[2] / CELL); cx++) {
      for (let cy = Math.floor(s.box[1] / CELL); cy <= Math.floor(s.box[3] / CELL); cy++) {
        const key = `${cx}:${cy}`;
        const list = cells.get(key);
        if (list) list.push(s);
        else cells.set(key, [s]);
      }
    }
  }
  return cells;
}

function* neighbours(cells: Map<string, Solid[]>, box: Bounds) {
  for (let cx = Math.floor(box[0] / CELL); cx <= Math.floor(box[2] / CELL); cx++) {
    for (let cy = Math.floor(box[1] / CELL); cy <= Math.floor(box[3] / CELL); cy++) yield* cells.get(`${cx}:${cy}`) ?? [];
  }
}

function insideTile(box: Bounds, { x, y, z }: Tile) {
  const side = 2 ** z;
  const lat = (row: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * row / side))) * 180) / Math.PI;
  return box[0] > (x / side) * 360 - 180 && box[2] < ((x + 1) / side) * 360 - 180 &&
    box[1] > lat(y + 1) && box[3] < lat(y);
}

function isIsolatedDetection(s: Solid, cells: Map<string, Solid[]>, heights: Heights) {
  const tile = s.detectionTile;
  if (!tile || s.polys.length !== 1 || s.polys[0].length !== 1) return false;
  const [west, south, east, north] = s.box;
  const lon = (west + east) / 2;
  const lat = (south + north) / 2;
  const metresLon = METRES_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
  if ((east - west) * metresLon > MAX_TINY_SPAN_M || (north - south) * METRES_PER_DEGREE > MAX_TINY_SPAN_M) return false;

  const ring = s.polys[0][0];
  let twiceArea = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    twiceArea += (ring[j][0] - west) * (ring[i][1] - south) - (ring[i][0] - west) * (ring[j][1] - south);
  }
  const area = (Math.abs(twiceArea) * metresLon * METRES_PER_DEGREE) / 2;
  if (area <= 0 || area > TINY_AREA_M2) return false;

  const dx = BUILDING_CLEARANCE_M / metresLon;
  const dy = BUILDING_CLEARANCE_M / METRES_PER_DEGREE;
  const surroundings: Bounds = [west - dx, south - dy, east + dx, north + dy];
  // A tile edge may crop the footprint or omit neighbouring buildings.
  if (!insideTile(surroundings, tile)) return false;
  for (const other of neighbours(cells, surroundings)) {
    if (other.id !== s.id && touch(other.box, surroundings)) return false;
  }
  return hasClearGround(heights, lon, lat);
}

// Whether a building's parts leave some of it floating: high up, with nothing
// reaching up to it underneath, its own or another building's (a tower's
// parts often stand on a podium held as a building of its own). Parts that
// stop well short of the building's height are no sign: its tower may be its own record.
function broken(parts: Solid[], standing: Map<string, Solid[]>, inParts: Set<Id>) {
  const rests = (p: Solid) => {
    for (const q of neighbours(standing, p.box)) {
      if (q !== p && !inParts.has(q.id) && q.base < p.base && q.top >= p.base - GAP && touch(q.box, p.box)) return true;
    }
    return false;
  };
  return parts.some((p) => p.base > FLOAT && !rests(p));
}

// How much of each of two footprints lies in the other, kept between passes for each map's `set`
const measured = new WeakMap<Tidied, Map<string, [number, number]>>();

/**
 * Tidies the loaded buildings. `set` holds the states the last call left,
 * so a call after the map moves only changes what changed.
 */
export function* tidyBuildings(map: MapLibre, source: string, layers: BuildingFeatures[], set: Tidied, heights: Heights | null = null) {
  const [wholeLayer, partLayer] = layers.map(({ layer }) => layer);
  const solids = new Map<Id, Solid>();
  // Buildings marked as drawn in parts
  const inParts = new Set<Id>();
  const parts = new Map<Id, Solid[]>();
  let visited = 0;
  for (const { layer, features } of layers) {
    for (const f of features) {
      if (++visited % 64 === 0) yield;
      const p = f.properties;
      if (f.id === undefined || p.is_underground === true) continue;
      const g = f.geometry;
      const polys: Ring[][] = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
      if (!polys.length) continue;
      // A building cut by tile edges comes in pieces with one id
      let s = solids.get(f.id);
      if (!s) {
        const height = num(p.height) ?? (num(p.num_floors) !== null ? STOREY * (p.num_floors as number) : null);
        const base = num(p.min_height) ?? (num(p.min_floor) !== null ? STOREY * (p.min_floor as number) : 0);
        const fromOsm = /OpenStreetMap/.test(String(p.sources ?? ""));
        const whole = layer === partLayer ? (p.building_id ?? f.id) : f.id;
        const automatic = p["@geometry_source"] === "Google Open Buildings" || p["@geometry_source"] === "Microsoft ML Buildings";
        const unclassified = p.class == null && (p.subtype == null || p.subtype === "unclassified");
        const detection = heights && layer === wholeLayer && automatic && !fromOsm && unclassified &&
          !p.has_parts && p.names == null && height === null && base === 0 && p.roof_height == null;
        s = {
          id: f.id,
          key: String(f.id),
          layer,
          whole,
          polys: [],
          box: [Infinity, Infinity, -Infinity, -Infinity],
          detectionTile: detection ? (f as typeof f & { tile?: Tile }).tile : undefined,
          base,
          top: height ?? Infinity,
          rank: [num(p.height) !== null ? 2 : height !== null ? 1 : 0, fromOsm ? 1 : 0],
        };
        solids.set(f.id, s);
        if (layer === wholeLayer && p.has_parts === true) inParts.add(f.id);
        if (layer === partLayer) {
          const list = parts.get(whole);
          if (list) list.push(s);
          else parts.set(whole, [s]);
        }
      }
      for (const poly of polys) {
        s.polys.push(poly);
        for (const [x, y] of poly[0]) {
          s.box[0] = Math.min(s.box[0], x);
          s.box[1] = Math.min(s.box[1], y);
          s.box[2] = Math.max(s.box[2], x);
          s.box[3] = Math.max(s.box[3], y);
        }
      }
    }
  }

  const want = new Map<Id, { s: Solid; state: State }>();
  const state = (s: Solid) => {
    let w = want.get(s.id);
    if (!w) want.set(s.id, (w = { s, state: { gone: false, whole: false, rest: 0 } }));
    return w.state;
  };
  const drawn = (s: Solid) => {
    const w = want.get(s.id)?.state;
    return w ? !w.gone && (w.whole || !inParts.has(s.id)) : !inParts.has(s.id);
  };
  // Index all footprints for both support and proximity checks.
  const standing = yield* grid(solids.values());
  let buildings = 0;
  for (const [id, list] of parts) {
    if (++buildings % 64 === 0) yield;
    const building = solids.get(id);
    if (!building) continue;
    if (!inParts.has(id)) {
      // Drawn in parts, though not marked so: the parts stand for it
      state(building).gone = true;
    } else if (broken(list, standing, inParts)) {
      state(building).whole = true;
      for (const part of list) state(part).gone = true;
    }
  }

  if (heights) {
    for (const s of solids.values()) {
      if (++visited % 64 === 0) yield;
      if (!parts.has(s.id) && isIsolatedDetection(s, standing, heights)) state(s).gone = true;
    }
  }

  let overlaps = measured.get(set);
  if (!overlaps) measured.set(set, (overlaps = new Map()));
  // Neighbours: pairs of drawn footprints that share some ground and height
  const cells = yield* grid([...solids.values()].filter(drawn));
  const pairs: [Solid, Solid, number, number][] = [];
  const looked = new Set<string>();
  let compared = 0;
  for (const list of cells.values()) {
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const area = boxArea(a.box);
      for (let j = i + 1; j < list.length; j++) {
        if (++compared % 512 === 0) yield;
        const b = list[j];
        // One above the other (a walkway over a road, say) never meets
        if (a.base >= b.top || b.base >= a.top) continue;
        // Most of one box must lie in the other's before the footprints are looked at
        const width = Math.min(a.box[2], b.box[2]) - Math.max(a.box[0], b.box[0]);
        const height = Math.min(a.box[3], b.box[3]) - Math.max(a.box[1], b.box[1]);
        if (width <= 0 || height <= 0 || width * height < 0.5 * Math.min(area, boxArea(b.box))) continue;
        const aFirst = a.key < b.key;
        const pair = aFirst ? `${a.key}|${b.key}` : `${b.key}|${a.key}`;
        if (looked.has(pair)) continue;
        looked.add(pair);
        // Measured once: the same two footprints are met again on every pass
        const known = `${pair}|${a.polys.length}|${b.polys.length}`;
        let both = overlaps.get(known);
        if (!both) overlaps.set(known, (both = aFirst ? [share(a, b), share(b, a)] : [share(b, a), share(a, b)]));
        pairs.push(aFirst ? [a, b, both[0], both[1]] : [a, b, both[1], both[0]]);
      }
    }
  }

  // Copies: the better record stays, by a height on record over storeys over
  // neither, then OpenStreetMap's outline, then the larger, then by id so it never flickers
  const area = (s: Solid) => boxArea(s.box);
  const better = (a: Solid, b: Solid) =>
    a.rank[0] !== b.rank[0] ? a.rank[0] > b.rank[0] : a.rank[1] !== b.rank[1] ? a.rank[1] > b.rank[1] : area(a) !== area(b) ? area(a) > area(b) : a.key < b.key;
  const agree = (a: Solid, b: Solid) => !Number.isFinite(a.top) || !Number.isFinite(b.top) || Math.min(a.top, b.top) >= AGREE * Math.max(a.top, b.top);
  const copies = (a: Solid, b: Solid, ab: number, ba: number) => a.whole !== b.whole && ab >= COPY && ba >= COPY && agree(a, b);
  let checked = 0;
  for (const [a, b, ab, ba] of pairs) {
    if (++checked % 128 === 0) yield;
    if (!copies(a, b, ab, ba) || !drawn(a) || !drawn(b)) continue;
    state(better(a, b) ? b : a).gone = true;
  }

  // One inside another, both heights known: inside and no taller, it is hidden
  const nested: [Solid, Solid][] = [];
  for (const [a, b, ab, ba] of pairs) {
    if (++checked % 128 === 0) yield;
    if (copies(a, b, ab, ba) || !drawn(a) || !drawn(b)) continue;
    const [inner, outer] = ab >= INSIDE && (ba < INSIDE || a.top <= b.top) ? [a, b] : ba >= INSIDE ? [b, a] : [null, null];
    if (!inner || !outer || !Number.isFinite(inner.top) || !Number.isFinite(outer.top) || inner.base < outer.base) continue;
    if (inner.top <= outer.top) state(inner).gone = true;
    else nested.push([inner, outer]);
  }
  // and taller, it starts on the other's roof
  for (const [inner, outer] of nested) {
    if (++checked % 128 === 0) yield;
    if (!drawn(inner) || !drawn(outer) || inner.base >= outer.top) continue;
    const s = state(inner);
    s.rest = Math.max(s.rest, outer.top);
  }

  // Only what changed; what has left the loaded tiles keeps its state
  const plain = (s: State) => !s.gone && !s.whole && !s.rest;
  const alike = (a: State, b: State) => a.gone === b.gone && a.whole === b.whole && a.rest === b.rest;
  for (const { s, state: st } of want.values()) {
    if (++checked % 64 === 0) yield;
    const key = `${s.layer}|${s.id}`;
    const had = set.get(key);
    if (had ? alike(had.state, st) : plain(st)) continue;
    map.setFeatureState({ source, sourceLayer: s.layer, id: s.id }, st);
    if (plain(st)) set.delete(key);
    else set.set(key, { layer: s.layer, id: s.id, state: st });
  }
  for (const [key, had] of set) {
    if (++checked % 64 === 0) yield;
    if (want.has(had.id) || !solids.has(had.id)) continue;
    map.setFeatureState({ source, sourceLayer: had.layer, id: had.id }, { gone: false, whole: false, rest: 0 });
    set.delete(key);
  }
  return set.size;
}
