"use client";

// The world map in the home page's second section: a small illustrated world
// that fills the window, which you can drag about and zoom into, with clouds
// drifting over it.
//
// - It lies under the 3D canvas, whose clouds cover the window and then blow
//   apart as the story reaches it (HeroShot.tsx). It opens zoomed in on where the visitor is: a guess from
//   their time zone, which also becomes the flight's "from". A small plane
//   then comes in over the map, turns down and lands there, in its own time.
// - Once in the clear it answers the pointer: hovering names the nearest
//   airport, a click picks it (trip.ts), a drag moves the map, the wheel, a
//   pinch or the buttons zoom. The plane flies the chosen route and leaves the
//   ribbon along it; on the hotel tab it lands in the chosen city and a pin
//   drops there.
//
// Everything on the map is drawn on one 2D canvas, every frame while it is in
// view. The land itself (coasts, lakes, rivers, borders) is costly to draw, so
// it is painted once into a spare canvas, a little larger than the window,
// and that picture is moved and stretched until the view settles or runs off
// its edge. Over it the wind blows: streaks that follow the wind right now
// (/api/weather; a model of the prevailing winds until it is read), which
// also carries the clouds, set where the sky is covered right now. Places are kept in map units: degrees of longitude across, and the
// Miller projection of the latitude down (so the far north is not stretched
// as much as on a Mercator map).
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { airportForTimeZone, type Airport } from "@/data/airports";
import type { Weather } from "@/app/api/weather/route";
import { isLowEnd } from "@/components/scene/perfTier";
import { cabinMotion, mapPlane, moveCabin, usePlaneHost } from "./mapPlaneState";
import { LAND_AT, PART, STACKED, UNDER, story } from "./story";
import { choose, getTrip, setTrip, subscribeTrip, useCabinOpen, useCityOpen } from "./trip";

// The 3D plane over the map uses the story's renderer, with its own renderer
// on the WebGL2 fallback. Loaded on its own, so three.js
// stays out of the page's first script and the hero's text and buttons come
// to life without waiting for it. Until it is drawing the map draws a flat
// plane.
const MapPlane = dynamic(() => import("./MapPlane"), { ssr: false });

const RAD = Math.PI / 180;
const mapY = (lat: number) => -(1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * Math.max(-89.5, Math.min(89.5, lat)) * RAD))) / RAD;

// The part of the world that is drawn: all the way round, from the Arctic
// islands to the tip of South America (Antarctica is left off)
const BOX = { left: -180, right: 180, top: mapY(84), bottom: mapY(-58) };
const BOX_W = BOX.right - BOX.left;
const BOX_H = BOX.bottom - BOX.top;

// ---- Look ----
const SEA_TOP = "#3972B4";
const SEA_BOTTOM = "#5E9FD6";
const SHORE = "rgba(196, 226, 247, 0.5)";
const GRID = "rgba(214, 233, 250, 0.2)";
const INK = "#232A4D";
const BORDER = "rgba(35, 42, 77, 0.22)";
const LAKE = "#6FA9DC";
const RIVER = "rgba(74, 134, 196, 0.7)";
const MAGENTA = "#E2287E";
const MAGENTA_DEEP = "#B8155F";
const CREAM = "#F8EEE1";
// The land's colour by latitude (degrees north): greens with sandy bands
// where the deserts are, paler towards the ice
const LAND: [number, string][] = [
  [84, "#F3F1E2"],
  [70, "#DCE6BC"],
  [52, "#B9D58E"],
  [36, "#D3DC8E"],
  [24, "#EEDD92"],
  [12, "#E2D283"],
  [0, "#A8D086"],
  [-14, "#C6D788"],
  [-26, "#EBDB90"],
  [-40, "#BBD68E"],
  [-58, "#DDE7C0"],
];

// ---- Zoom ----
const MAX_ZOOM = 12;
// How much nearer the map comes when the camera goes in on the plane to choose a
// cabin. The plane is high above it, so the plane grows far more than this
const CABIN_ZOOM = 3.2;
// How far the plane's shadow falls from it then, as a share of its length
const CABIN_SHADOW = 0.09;
// On the map the shadow is drawn smaller than the plane; up close it matches it
const CABIN_SHADOW_GROWS = 1.3;
// How long the "Ctrl + scroll to zoom" hint stays after a plain scroll (ms)
const HINT_MS = 1400;
// At zoom 1 the map covers the window. It opens this far in, on the visitor's
// own part of the world (less on narrow windows, which show less of it)
const HOME_ZOOM = 3;
const HOME_ZOOM_STACKED = 2.3;
// Seen through the parting clouds the map starts this much further off, and
// comes up to its size as they go
const DIVE_FROM = 0.72;
// Room kept clear at the top for the navbar and the section's title (px)
const TOP = 76;
const TOP_STACKED = 150;
// Past this the finer coastline is drawn
const FINE_FROM = 2.2;
// How quickly the view eases to where it is headed (per second)
const VIEW_EASE = 9;
const MANUAL_ZOOM_MS = 240;
// A press that moves further than this is a drag, not a click (px)
const DRAG_FROM = 6;
// Which airport the pointer means (px): one whose dot is right under it
// (ON_DOT), else one whose name tag it is on, else the nearest dot within
// REACH (wider for a finger). The one already meant keeps a head start
// (STICKY, share of its distance), so it doesn't flicker between two
const ON_DOT = 17;
const REACH = 26;
const REACH_TOUCH = 36;
const STICKY = 0.7;
// A press that began on an airport may wander this far and still be a click (px)
const CLICK_SLACK = 12;

// ---- The plane and its ribbon ----
// A leg takes this long, plus this much per map unit flown (seconds)
const LEG_TIME = 1.0;
const LEG_TIME_PER_UNIT = 0.012;
const REEL_TIME = 0.5;
// The landing: how long it takes (seconds), how much bigger the plane is at
// the start of it, when it is still high over the map, and how far off its
// shadow lies then (px)
const LAND_TIME = 2.4;
const LAND_HEIGHT = 1.7;
const LAND_SHADOW = 54;
// Its shadow's offset when it is down, flying just over the map (px), and
// the 3D plane's length for the flat one's size
const SHADOW = 5;
const PLANE_LENGTH = 2.2;
// How far a route bows off the straight line, as a share of its length
const BOW = 0.2;
// The 3D plane's shadow, an airliner from above, nose up in a 24 box
const AIRLINER = "M12 1.5l1.5 7.6L21.5 14v2.2l-8-2.1-.5 5 2.6 1.9v1.5L12 21.4l-3.6 1.1V21l2.6-1.9-.5-5-8 2.1V14l8-4.9z";
// The flat plane, nose up in a 24 box: a chubby body, round-tipped wings and
// tail, engines and a windscreen. The left halves, mirrored for the right
const PLANE_BODY = "M12 1.2C14.1 1.2 15.2 3.2 15.2 5.6V18.8C15.2 20.8 13.8 22.4 12 22.4S8.8 20.8 8.8 18.8V5.6C8.8 3.2 9.9 1.2 12 1.2Z";
const PLANE_WING = "M9.6 7.4L2 12.1C0.7 12.9 0.7 15.7 2.3 15.6L9.6 14.4Z";
const PLANE_TAIL = "M10 16.4L6.3 18.9C5.2 19.7 5.6 21.8 6.9 21.6L10 21Z";
const PLANE_SCREEN = "M9.7 4.8Q12 6.5 14.3 4.8L14 6.2Q12 7.8 10 6.2Z";
// The left engine's middle and half sizes
const PLANE_ENGINE = { x: 5.4, y: 10.5, rx: 1.15, ry: 1.75 };

// Airports named at every zoom; the rest are named as you zoom in
const MAJOR = new Set(["YVR", "LAX", "ORD", "JFK", "MEX", "GRU", "LHR", "CAI", "JNB", "DXB", "DEL", "SIN", "PEK", "HND", "SYD"]);
// Faint routes across the map, for life
const NETWORK = ["JFK-LHR", "ORD-CDG", "LAX-JFK", "YVR-ORD", "MIA-GRU", "JFK-GRU", "GRU-LIS", "LHR-CAI", "CAI-DXB", "LHR-JNB", "CAI-NBO", "DXB-DEL", "DXB-SIN", "SIN-SYD", "SIN-HND", "PEK-FRA", "HND-LAX", "SYD-LAX", "DEL-HND", "JNB-GRU"];

const LABELS: { text: string; lat: number; lon: number; sea?: boolean }[] = [
  { text: "NORTH\nAMERICA", lat: 50, lon: -104 },
  { text: "SOUTH\nAMERICA", lat: -10, lon: -58 },
  { text: "EUROPE", lat: 51.5, lon: 26 },
  { text: "AFRICA", lat: 9, lon: 21 },
  { text: "ASIA", lat: 50, lon: 92 },
  { text: "OCEANIA", lat: -25, lon: 134 },
  { text: "PACIFIC\nOCEAN", lat: 6, lon: -140, sea: true },
  { text: "ATLANTIC\nOCEAN", lat: 30, lon: -44, sea: true },
  { text: "INDIAN\nOCEAN", lat: -26, lon: 80, sea: true },
];

// ---- The wind ----
// The wind right now, when the weather has been read (/api/weather: a coarse
// grid over the world, smoothed between its points); until then, and if the
// weather service does not answer, a model of the prevailing winds: the trade winds blowing
// west and towards the equator, the westerlies of the middle latitudes with
// their slow waves, the polar easterlies, and the standing highs and lows the
// air turns round (anticlockwise round a low in the north, the other way in
// the south). East and north, in rough metres a second.
const SWIRLS: { lon: number; lat: number; r: number; spin: number }[] = [
  { lon: -25, lat: 62, r: 12, spin: 15 }, // Icelandic low
  { lon: -172, lat: 53, r: 14, spin: 15 }, // Aleutian low
  { lon: -35, lat: 33, r: 17, spin: -11 }, // Azores high
  { lon: -145, lat: 34, r: 19, spin: -11 }, // North Pacific high
  { lon: 100, lat: 50, r: 17, spin: -8 }, // Siberian high
  { lon: 78, lat: 23, r: 10, spin: 8 }, // monsoon low
  { lon: -10, lat: -30, r: 17, spin: 11 }, // South Atlantic high
  { lon: -100, lat: -31, r: 19, spin: 11 }, // South Pacific high
  { lon: 80, lat: -31, r: 17, spin: 11 }, // South Indian high
];
const blown = { u: 0, v: 0 };
let weather: Weather | null = null;
// Where a place falls on the weather's grid: the two columns and two rows
// round it and how far it is between them
const cell = { c0: 0, c1: 0, r0: 0, r1: 0, fx: 0, fy: 0 };
function onGrid(w: Weather, lon: number, lat: number) {
  const x = (((lon - w.west) / w.stepLon) % w.cols + w.cols) % w.cols;
  const y = clamp((lat - w.south) / w.stepLat, 0, w.rows - 1.001);
  cell.c0 = Math.floor(x);
  cell.c1 = (cell.c0 + 1) % w.cols;
  cell.r0 = Math.floor(y);
  cell.r1 = cell.r0 + 1;
  cell.fx = x - cell.c0;
  cell.fy = y - cell.r0;
}
const between = (w: Weather, field: number[]) =>
  (field[cell.r0 * w.cols + cell.c0] * (1 - cell.fx) + field[cell.r0 * w.cols + cell.c1] * cell.fx) * (1 - cell.fy) +
  (field[cell.r1 * w.cols + cell.c0] * (1 - cell.fx) + field[cell.r1 * w.cols + cell.c1] * cell.fx) * cell.fy;
/** Cloud cover at a place (0..1), or -1 when the weather has not been read */
function cloudAt(lon: number, lat: number) {
  if (!weather) return -1;
  onGrid(weather, lon, lat);
  return between(weather, weather.cloud) / 100;
}
function windAt(lon: number, lat: number, seconds: number) {
  lon = wrapLon(lon);
  if (weather) {
    onGrid(weather, lon, lat);
    blown.u = between(weather, weather.u);
    blown.v = between(weather, weather.v);
    return blown;
  }
  const far = Math.abs(lat);
  // Easterly trades, westerlies from 30°, easterlies again near the poles
  let u = far < 60 ? -6.5 * Math.cos(3 * lat * RAD) : Math.max(-2.5, 6.5 - (far - 60) * 0.55);
  let v = far < 30 ? -3 * Math.sin(6 * lat * RAD) : 0;
  // The westerlies meander: five waves round the world, creeping east
  const band = Math.exp(-(((far - 47) / 14) ** 2));
  const wave = 5 * lon * RAD + (lat > 0 ? 0 : 1.3) - seconds * 0.04;
  v += 4.5 * band * Math.sin(wave);
  u += 1.5 * band * Math.cos(wave * 0.5);
  for (const c of SWIRLS) {
    let dx = lon - c.lon;
    if (dx > 180) dx -= 360;
    if (dx < -180) dx += 360;
    const dy = lat - c.lat;
    const d = (dx * dx + dy * dy) / (c.r * c.r);
    if (d > 5) continue;
    const pull = (c.spin * Math.exp(-d)) / c.r;
    u -= dy * pull;
    v += dx * pull;
  }
  blown.u = u;
  blown.v = v;
  return blown;
}
// The streaks: one to about this many px² of window (within these counts),
// how long each lives (seconds) and how fast it moves (degrees a second for
// each m/s, at zoom 1; slower on the map the closer you are). Each keeps the
// last TAIL places it has been, one every TAIL_EVERY seconds, in map units,
// so its tail stays on the map while the map is dragged or zoomed, and
// nothing has to be kept or faded between frames
const STREAK_AREA = 1800;
const STREAKS: [number, number] = [220, 760];
const STREAK_LIFE: [number, number] = [2.5, 6.5];
const STREAK_SPEED = 0.9;
const TAIL = 9;
const TAIL_EVERY = 0.05;
// The tail in three strengths, from the head back
const TAIL_ALPHA = [0.6, 0.38, 0.18];

// ---- The clouds over the map ----
// Not many. With the weather read, they sit where the cloud cover is thick
// right now, bigger where it is thicker; otherwise where clouds usually
// gather: along the equator and the storm tracks of the middle latitudes.
// Each rides the wind a little way from its place, fades out and starts
// again, so the picture stays true. They are see-through so the map reads
// under them, and thin further as you zoom in
const CLOUD_SPRITES = ["mid-08", "mid-03", "mid-06", "mid-12", "mid-01", "mid-09", "mid-05", "mid-11"];
const CLOUD_BELTS: [lat: number, spread: number, count: number][] = [
  [6, 9, 7],
  [48, 11, 7],
  [-46, 9, 6],
  [24, 8, 2],
  [-20, 8, 2],
  [70, 6, 2],
];
const CLOUDS_MOST = 28;
// Live clouds keep this far apart (degrees), and are only put where the sky
// is at least this covered
const CLOUD_APART = 13;
const CLOUD_FROM = 0.45;
const CLOUD_SPEED = 0.03; // degrees a second for each m/s of wind
const CLOUD_REACH = 9; // degrees from its place before it starts again
const CLOUD_ALPHA: [number, number] = [0.62, 0.36];
const CLOUDS_THIN: [number, number] = [4, 7];
type Cloud = { lon: number; lat: number; dx: number; dy: number; age: number; width: number; src: string; flip: boolean };
function cloudsFrom(): Cloud[] {
  const made: Cloud[] = [];
  const add = (lon: number, lat: number, width: number, n: number) =>
    made.push({ lon, lat, dx: 0, dy: 0, age: pick(n + 0.9) * 40, width, src: CLOUD_SPRITES[n % CLOUD_SPRITES.length], flip: pick(n + 0.8) > 0.5 });
  if (weather) {
    // Try places all over the map, thickest cover first
    const tries = Array.from({ length: 500 }, (_, n) => {
      const lon = -180 + pick(n + 0.1) * 360;
      const lat = -54 + pick(n + 0.4) * 132;
      return { lon, lat, cover: cloudAt(lon, lat), n };
    }).sort((a, b) => b.cover - a.cover);
    for (const t of tries) {
      if (made.length >= CLOUDS_MOST || t.cover < CLOUD_FROM) break;
      const close = made.some((c) => {
        let dx = Math.abs(c.lon - t.lon);
        if (dx > 180) dx = 360 - dx;
        return dx * dx + (c.lat - t.lat) ** 2 < CLOUD_APART * CLOUD_APART;
      });
      if (!close) add(t.lon, t.lat, 16 + 26 * t.cover, t.n);
    }
    return made;
  }
  let n = 0;
  for (const [lat, spread, count] of CLOUD_BELTS) {
    for (let i = 0; i < count; i++) {
      n++;
      add(-180 + ((i + pick(n)) / count) * 360, clamp(lat + (pick(n + 0.3) - 0.5) * 2 * spread, -54, 80), 20 + pick(n + 0.6) * 26, n);
    }
  }
  return made;
}
const pick = (n: number) => {
  const x = Math.sin(n * 91.7 + 17.3) * 43758.5453;
  return x - Math.floor(x);
};
const invY = (y: number) => (Math.atan(Math.exp((-y * RAD) / 1.25)) - Math.PI / 4) / 0.4 / RAD;

// The land is painted this much wider than the window on every side, at most
// this many device pixels to a CSS pixel, and again once the view has been
// still for this long (ms)
const BASE_PAD = 0.35;
const MAX_DPR = 1.5;
const SETTLE = 380;

type World = { land: number[][]; borders: number[][]; lakes?: number[][]; rivers?: number[][] };
type Shape = { land: Line[]; borders: Line[]; lakes: Line[]; rivers: Line[] };
type Pt = { x: number; y: number };
type Route = { a: Pt; b: Pt; c: Pt; length: number };

const spot = (a: Airport): Pt => ({ x: a.lon, y: mapY(a.lat) });
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const smooth = (x: number, a: number, b: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const damp = (from: number, to: number, rate: number, dt: number) => to + (from - to) * Math.exp(-rate * dt);
// The map goes on round the world sideways, without end: everything on it is
// drawn again a whole turn (360 map units) along wherever that is in view.
// `nearTo`: the copy of x, whole turns round, nearest `ref`
const TURN = 360;
const nearTo = (x: number, ref: number) => x + TURN * Math.round((ref - x) / TURN);
// A longitude back in -180..180
const wrapLon = (lon: number) => ((((lon + 180) % TURN) + TURN) % TURN) - 180;

// A flight's length on the ground (km, the great circle) and its time in the
// air at an airliner's usual cruise, with time for the climb and the descent.
// Further than a nonstop usually goes, it allows for a stop on the way
const EARTH_KM = 6371;
const CRUISE_KMH = 840;
const CLIMB_AND_DESCENT_H = 0.5;
const NONSTOP_KM = 15000;
const STOP_H = 2;
function tripFacts(a: Airport, b: Airport) {
  const p1 = a.lat * RAD;
  const p2 = b.lat * RAD;
  const h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2;
  const km = 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
  const stops = km > NONSTOP_KM ? 1 : 0;
  const hours = km / CRUISE_KMH + CLIMB_AND_DESCENT_H + stops * STOP_H;
  // To the nearest five minutes
  const minutes = Math.max(5, Math.round((hours * 60) / 5) * 5);
  return { km, minutes, stops };
}

// A route from a to b: a curve bowed towards the top of the map. It goes the
// short way round, so b may lie a turn along from its place on the map, and
// the route runs on over the edge into the next turn of the map
function makeRoute(a: Pt, to: Pt): Route {
  let dx = to.x - a.x;
  if (dx > 180) dx -= 360;
  if (dx < -180) dx += 360;
  const b = { x: a.x + dx, y: to.y };
  const length = Math.hypot(dx, b.y - a.y);
  // The normal that points up the map
  let nx = -(b.y - a.y);
  let ny = dx;
  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  const lift = (BOW * length) / Math.max(1e-6, Math.hypot(nx, ny));
  return { a, b, c: { x: (a.x + b.x) / 2 + nx * lift, y: (a.y + b.y) / 2 + ny * lift }, length };
}
const along = (r: Route, t: number): Pt => ({
  x: (1 - t) ** 2 * r.a.x + 2 * (1 - t) * t * r.c.x + t * t * r.b.x,
  y: (1 - t) ** 2 * r.a.y + 2 * (1 - t) * t * r.c.y + t * t * r.b.y,
});

// The outlines in map units, each line with the box it lies in, so that only
// the ones in view need drawing. A line that crosses the edge of the map
// carries on past it, and is added again a whole turn back, so both ends show
type Line = { at: Float32Array; box: [west: number, north: number, east: number, south: number] };
function outline(lines: number[][]): Line[] {
  const out: Line[] = [];
  for (const line of lines) {
    const n = line.length / 2;
    if (n < 2) continue;
    const lons = [line[0]];
    for (let i = 1; i < n; i++) {
      let lon = line[2 * i];
      while (lon - lons[i - 1] > 180) lon -= 360;
      while (lon - lons[i - 1] < -180) lon += 360;
      lons.push(lon);
    }
    // All the way round (Antarctica): not on this map
    if (Math.abs(lons[n - 1] - lons[0]) > 180) continue;
    const least = Math.min(...lons);
    const most = Math.max(...lons);
    const ys = lons.map((_, i) => mapY(line[2 * i + 1]));
    const north = Math.min(...ys);
    const south = Math.max(...ys);
    for (const turn of [0, ...(least < -180 ? [360] : []), ...(most > 180 ? [-360] : [])]) {
      const at = new Float32Array(2 * n);
      for (let i = 0; i < n; i++) {
        at[2 * i] = lons[i] + turn;
        at[2 * i + 1] = ys[i];
      }
      out.push({ at, box: [least + turn, north, most + turn, south] });
    }
  }
  return out;
}
// One path of the lines that reach into this part of the map
// `step`: half a pixel in map units. Points closer together than that are
// passed over and shapes smaller than that left out: nobody can see them, and
// at a low zoom they are most of the fine outline
function gather(lines: Line[], west: number, north: number, east: number, south: number, closed: boolean, step: number) {
  const path = new Path2D();
  const near = step * step;
  for (const { at, box } of lines) {
    if (box[2] < west || box[0] > east || box[3] < north || box[1] > south) continue;
    if (box[2] - box[0] < step && box[3] - box[1] < step) continue;
    let x = at[0];
    let y = at[1];
    path.moveTo(x, y);
    const last = at.length - 2;
    for (let i = 2; i <= last; i += 2) {
      const dx = at[i] - x;
      const dy = at[i + 1] - y;
      if (dx * dx + dy * dy < near && i < last) continue;
      x = at[i];
      y = at[i + 1];
      path.lineTo(x, y);
    }
    if (closed) path.closePath();
  }
  return path;
}

// Offload world-110m / world-50m JSON parsing and Miller projection to a Web Worker
// so loading world-50m.json (1.54 MB, 125k points) never stalls the main thread.
const OUTLINE_WORKER_SRC = `
const RAD = Math.PI / 180;
const mapY = (lat) => -(1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * Math.max(-89.5, Math.min(89.5, lat)) * RAD))) / RAD;
function outline(lines) {
  const out = [];
  for (const line of lines) {
    const n = line.length / 2;
    if (n < 2) continue;
    const lons = [line[0]];
    for (let i = 1; i < n; i++) {
      let lon = line[2 * i];
      while (lon - lons[i - 1] > 180) lon -= 360;
      while (lon - lons[i - 1] < -180) lon += 360;
      lons.push(lon);
    }
    if (Math.abs(lons[n - 1] - lons[0]) > 180) continue;
    let least = lons[0], most = lons[0];
    for (let i = 1; i < n; i++) {
      if (lons[i] < least) least = lons[i];
      if (lons[i] > most) most = lons[i];
    }
    const ys = new Array(n);
    let north = Infinity, south = -Infinity;
    for (let i = 0; i < n; i++) {
      const y = mapY(line[2 * i + 1]);
      ys[i] = y;
      if (y < north) north = y;
      if (y > south) south = y;
    }
    const turns = [0];
    if (least < -180) turns.push(360);
    if (most > 180) turns.push(-360);
    for (const turn of turns) {
      const at = new Float32Array(2 * n);
      for (let i = 0; i < n; i++) {
        at[2 * i] = lons[i] + turn;
        at[2 * i + 1] = ys[i];
      }
      out.push({ at, box: [least + turn, north, most + turn, south] });
    }
  }
  return out;
}
self.onmessage = async ({ data: { id, url } }) => {
  try {
    const res = await fetch(url);
    const w = await res.json();
    const shape = {
      land: outline(w.land),
      borders: outline(w.borders),
      lakes: outline(w.lakes || []),
      rivers: outline(w.rivers || []),
    };
    const transfer = [];
    for (const list of [shape.land, shape.borders, shape.lakes, shape.rivers]) {
      for (const item of list) transfer.push(item.at.buffer);
    }
    self.postMessage({ id, shape }, transfer);
  } catch {
    self.postMessage({ id, error: true });
  }
};
`;

// `shown`: the clouds cover the window or have parted, so the map is drawn.
// `live`: it is in the clear and answers the pointer.
export default function WorldMap({ airports, shown, live: docked }: { airports: Airport[]; shown: boolean; live: boolean }) {
  const byCode = useMemo(() => new Map(airports.map((airport) => [airport.code, airport])), [airports]);
  const inCity = useCityOpen();
  const [inView, setInView] = useState(true);
  const inCabin = useCabinOpen();
  const planeHost = usePlaneHost();
  // Nothing of the map's own to use while the camera is in on the plane
  const free = docked && !inCabin;
  const [mounted, setMounted] = useState(false);
  if (shown && !mounted) setMounted(true);
  // Pre-warm the 3D plane and map assets while idle on the hero poster so
  // the first scroll from Hero to Map never freezes mid-transition.
  useEffect(() => {
    let idle = 0;
    let timer = 0;
    const early = () => {
      const ask = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1));
      idle = ask(() => setMounted(true), { timeout: 3000 });
    };
    if (document.readyState === "complete") timer = window.setTimeout(early, 900);
    else window.addEventListener("load", () => (timer = window.setTimeout(early, 900)), { once: true });
    return () => {
      window.clearTimeout(timer);
      window.cancelIdleCallback?.(idle);
    };
  }, []);
  // On ultra-low-end WebGL2 fallback, keep the crisp 2D map plane instead of
  // spinning up a separate WebGL2 context until the user opens CabinView.
  const mountPlane = mounted && (!isLowEnd() || planeHost !== "own" || inCabin);
  const canvas = useRef<HTMLCanvasElement>(null);
  const isDocked = useRef(docked);
  const shouldRun = shown && !inCity && inView;
  const runRef = useRef(shouldRun);
  const syncLoop = useRef<(() => void) | null>(null);
  const startAssets = useRef<(() => void) | null>(null);
  // The buttons' way in to the map, filled in by the effect below
  const controls = useRef<{ zoom: (factor: number) => void; home: () => void }>({ zoom: () => {}, home: () => {} });
  const hint = useRef<HTMLParagraphElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    isDocked.current = docked;
  }, [docked]);

  useEffect(() => {
    if (shown || mounted) startAssets.current?.();
  }, [shown, mounted]);

  useEffect(() => {
    runRef.current = shouldRun;
    syncLoop.current?.();
  }, [shouldRun]);

  useEffect(() => {
    const el = canvas.current;
    const main = el?.getContext("2d");
    if (!el || !main) return;
    // What the drawing below draws on: the map's canvas, or for a moment one
    // of the kept layers (`kept`, under "Drawing")
    let g: CanvasRenderingContext2D = main;
    const lowEnd = isLowEnd();
    const maxDpr = lowEnd ? 1 : MAX_DPR;
    const fineFrom = lowEnd ? 4.5 : FINE_FROM;
    const streakBounds: [number, number] = lowEnd ? [80, 180] : STREAKS;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const family = getComputedStyle(document.documentElement).getPropertyValue("--font-poppins").trim() || "sans-serif";
    // The flat plane's pieces (PLANE_*), both sides
    const plane = (() => {
      const mirror = new DOMMatrix([-1, 0, 0, 1, 24, 0]);
      const both = (d: string) => {
        const path = new Path2D(d);
        path.addPath(new Path2D(d), mirror);
        return path;
      };
      const engines = new Path2D();
      const { x, y, rx, ry } = PLANE_ENGINE;
      engines.ellipse(x, y, rx, ry, 0, 0, 7);
      engines.moveTo(24 - x + rx, y);
      engines.ellipse(24 - x, y, rx, ry, 0, 0, 7);
      return { airliner: new Path2D(AIRLINER), body: new Path2D(PLANE_BODY), wings: both(PLANE_WING), tail: both(PLANE_TAIL), engines, screen: new Path2D(PLANE_SCREEN) };
    })();

    // ---- The outlines, and the clouds' pictures ----
    const shapes: { coarse: Shape | null; fine: Shape | null; asked: boolean } = {
      coarse: null,
      fine: null,
      asked: false,
    };
    let live = true;
    let outlineWorker: Worker | null = null;
    let outlineWorkerUrl: string | null = null;
    let reqId = 0;
    const pendingShapes = new Map<number, (shape: Shape | null) => void>();
    const getOutlineWorker = () => {
      if (outlineWorker || typeof Worker === "undefined") return outlineWorker;
      try {
        outlineWorkerUrl = URL.createObjectURL(new Blob([OUTLINE_WORKER_SRC], { type: "application/javascript" }));
        outlineWorker = new Worker(outlineWorkerUrl);
        outlineWorker.onmessage = (e: MessageEvent<{ id: number; shape?: Shape; error?: boolean }>) => {
          const resolve = pendingShapes.get(e.data.id);
          if (!resolve) return;
          pendingShapes.delete(e.data.id);
          resolve(e.data.error ? null : (e.data.shape ?? null));
        };
        outlineWorker.onerror = () => {
          for (const resolve of pendingShapes.values()) resolve(null);
          pendingShapes.clear();
          outlineWorker?.terminate();
          outlineWorker = null;
        };
      } catch {
        outlineWorker = null;
      }
      return outlineWorker;
    };
    const loadDirect = (name: string, into: "coarse" | "fine") =>
      fetch(`/data/${name}.json`)
        .then((r) => r.json())
        .then((w: World) => {
          if (live) shapes[into] = { land: outline(w.land), borders: outline(w.borders), lakes: outline(w.lakes ?? []), rivers: outline(w.rivers ?? []) };
        })
        .catch(() => undefined);
    const load = (name: string, into: "coarse" | "fine") => {
      const worker = getOutlineWorker();
      if (!worker) {
        void loadDirect(name, into);
        return;
      }
      const id = ++reqId;
      pendingShapes.set(id, (shape) => {
        if (!live) return;
        if (shape) shapes[into] = shape;
        else void loadDirect(name, into);
        // Once the fine map is in (and no other request is queued), release the worker thread.
        if (into === "fine" && pendingShapes.size === 0 && outlineWorker) {
          outlineWorker.terminate();
          outlineWorker = null;
          if (outlineWorkerUrl) {
            URL.revokeObjectURL(outlineWorkerUrl);
            outlineWorkerUrl = null;
          }
        }
      });
      worker.postMessage({ id, url: new URL(`/data/${name}.json`, window.location.href).href });
    };
    // Each cloud picture, and its shape in ink for the shadow it casts
    const sprites = new Map<string, { img: HTMLImageElement; shadow: HTMLCanvasElement | null }>();
    let clouds = cloudsFrom();
    let gone = false;
    let assetsBegun = false;
    const beginAssets = () => {
      if (assetsBegun) return;
      assetsBegun = true;
      load("world-110m", "coarse");
      for (const src of CLOUD_SPRITES) {
        const img = new Image();
        const entry = { img, shadow: null as HTMLCanvasElement | null };
        img.onload = () => {
          const c = document.createElement("canvas");
          c.width = 256;
          c.height = Math.max(1, Math.round((256 * img.naturalHeight) / img.naturalWidth));
          const cg = c.getContext("2d");
          if (!cg) return;
          cg.drawImage(img, 0, 0, c.width, c.height);
          cg.globalCompositeOperation = "source-in";
          cg.fillStyle = INK;
          cg.fillRect(0, 0, c.width, c.height);
          entry.shadow = c;
        };
        // The same request as three's loader makes for the hero's clouds (some
        // pictures are shared, and preloaded that way: HomeStory.tsx), so the
        // browser can hand over the copy it already has
        img.crossOrigin = "anonymous";
        img.src = `/sprites/clouds/${src}.webp`;
        sprites.set(src, entry);
      }
      // The weather right now, if it can be had
      fetch("/api/weather")
        .then((res) => (res.ok ? (res.json() as Promise<Weather>) : null))
        .then((w) => {
          if (gone || !w?.u?.length) return;
          weather = w;
          clouds = cloudsFrom();
        })
        .catch(() => undefined);
    };
    startAssets.current = beginAssets;
    if (runRef.current || story.p >= 0.01) beginAssets();

    // ---- The view ----
    // The window (CSS px), the part of it clear of the title and the panel, and
    // the scale at zoom 1, where the map covers the window
    const size = { w: 1, h: 1, dpr: 1, stacked: false, k0: 1, cx: 0, cy: 0, clearW: 1, clearH: 1 };
    // The map point shown at the middle of the clear part, and the zoom
    let dive = 1;
    const view = { x: 10, y: mapY(22), z: 1 };
    const goal = { ...view };
    let manualZoom: { from: typeof view; began: number } | null = null;
    let refineManualZoom = false;
    const stopManualZoom = () => {
      if (manualZoom) Object.assign(goal, view);
      manualZoom = null;
      refineManualZoom = false;
    };
    const scale = (camera = view) => size.k0 * camera.z * dive;
    const toScreen = (p: Pt, camera = view): Pt => {
      const k = scale(camera);
      return { x: size.cx + (p.x - camera.x) * k, y: size.cy + (p.y - camera.y) * k };
    };
    // Sideways it goes on for ever; up and down it stops where the map does,
    // so no empty sea shows above or below it
    const keepIn = (v: typeof view) => {
      v.z = clamp(v.z, 1, MAX_ZOOM);
      const s = size.k0 * v.z;
      const least = BOX.top + size.cy / s;
      const most = BOX.bottom - (size.h - size.cy) / s;
      v.y = least <= most ? clamp(v.y, least, most) : (least + most) / 2;
    };
    // The part of the map in the window (map units)
    const shownX = () => {
      const s = scale();
      return { west: view.x - size.cx / s, east: view.x + (size.w - size.cx) / s };
    };
    // The whole turns along which something lying between lo and hi (map x)
    // shows in the window, give or take `margin` px
    const turnsOver = (lo: number, hi: number, margin = 0) => {
      const { west, east } = shownX();
      const m = margin / scale();
      const out: number[] = [];
      for (let n = Math.ceil((west - m - hi) / TURN); n <= Math.floor((east + m - lo) / TURN); n++) out.push(n * TURN);
      return out;
    };
    // On the screen, at the turn nearest the middle of the view
    const toScreenNear = (p: Pt, camera = view): Pt => toScreen({ x: nearTo(p.x, camera.x), y: p.y }, camera);
    // Where the visitor is, as near as the time zone tells; the flight starts there
    const here = airportForTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone, airports) ?? getTrip().from ?? airports[0];
    setTrip({ from: here, to: getTrip().to === here ? null : getTrip().to });
    const homeZoom = () => (size.stacked ? HOME_ZOOM_STACKED : HOME_ZOOM);
    const home = () => {
      stopManualZoom();
      const at = getTrip().from ?? here;
      goal.z = homeZoom();
      goal.x = nearTo(at.lon, view.x);
      goal.y = mapY(at.lat);
      keepIn(goal);
    };
    // Zoom about a point on the screen, which stays where it is
    const zoomAt = (z: number, px: number, py: number) => {
      const before = scale(goal);
      goal.z = clamp(z, 1, MAX_ZOOM);
      const shift = 1 / before - 1 / scale(goal);
      goal.x += (px - size.cx) * shift;
      goal.y += (py - size.cy) * shift;
      keepIn(goal);
    };
    const zoom = (factor: number, px: number, py: number) => {
      const z = clamp(goal.z * factor, 1, MAX_ZOOM);
      if (z === goal.z) return;
      const from = { ...view };
      Object.assign(goal, from);
      zoomAt(z, px, py);
      refineManualZoom = true;
      if (still) Object.assign(view, goal);
      else manualZoom = { from, began: performance.now() };
    };
    // Show these two places with room round them
    const fit = (a: Pt, b: Pt, extra = 0) => {
      stopManualZoom();
      const w = Math.abs(b.x - a.x) * 1.25 + 60;
      const h = Math.abs(b.y - a.y) + extra + 50;
      goal.z = clamp(Math.min(size.clearW / (w * size.k0), size.clearH / (h * size.k0)), 1, 6);
      goal.x = nearTo((a.x + b.x) / 2, view.x);
      goal.y = (a.y + b.y) / 2 - extra / 2;
      keepIn(goal);
    };

    let first = true;
    let elRect: DOMRect | null = null;
    const clearElRect = () => {
      elRect = null;
    };
    const layout = () => {
      elRect = null;
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(maxDpr, window.devicePixelRatio || 1);
      const panel = document.getElementById("trip-panel");
      const stacked = w / h < STACKED;
      const top = stacked ? TOP_STACKED : TOP;
      const right = stacked ? w : w - (panel?.offsetWidth ?? 0.34 * w) - 0.05 * w - 20;
      const bottom = stacked ? h - (panel?.offsetHeight ?? 0.45 * h) - 24 : h;
      Object.assign(size, { w, h, dpr, stacked, clearW: Math.max(120, right), clearH: Math.max(120, bottom - top), cx: right / 2, cy: (top + bottom) / 2 });
      size.k0 = Math.max(w / BOX_W, h / BOX_H);
      if (first) {
        home();
        Object.assign(view, goal);
        first = false;
      }
    };
    const watch = new ResizeObserver(layout);
    watch.observe(el);
    layout();
    controls.current = {
      zoom: (factor) => zoom(factor, size.cx, size.cy),
      home,
    };
    // A hotel search dives into its city, under the city view that opens over
    // the map (CityView.tsx); closing it comes back out
    let diveCity: Airport | null = null;
    const stopDive = subscribeTrip(() => {
      const city = getTrip().search?.city ?? null;
      if (city === diveCity) return;
      stopManualZoom();
      const back = !city && diveCity;
      diveCity = city;
      if (city) {
        goal.x = nearTo(city.lon, view.x);
        goal.y = mapY(city.lat);
        goal.z = MAX_ZOOM;
        keepIn(goal);
      } else if (back) {
        goal.z = Math.min(goal.z, 6);
      }
    });

    // ---- The plane ----
    const fly = {
      key: "",
      route: null as Route | null,
      t: 1,
      time: 1,
      // The ribbon's old end, reeled in when the plane lands (hotel tab)
      reel: 0,
      lands: false,
      landed: 0,
      // The ribbon it arrived with
      arrivalReel: 0,
      at: { x: 0, y: 0 } as Pt,
      heading: Math.PI,
      // How far and how long the chosen flight is, shown on its arc
      facts: null as ReturnType<typeof tripFacts> | null,
      shown: false,
    };
    const start = (to: Pt, from: Pt | null, lands: boolean) => {
      const at = from ?? fly.at;
      const a = { x: nearTo(at.x, to.x), y: at.y };
      if (Math.hypot(to.x - a.x, to.y - a.y) < 0.01) {
        fly.route = null;
        fly.at = to;
        fly.lands = lands;
        return;
      }
      fly.route = makeRoute(a, to);
      fly.t = 0;
      fly.time = LEG_TIME + LEG_TIME_PER_UNIT * fly.route.length;
      fly.reel = 0;
      fly.lands = lands;
    };

    // ---- The pointer ----
    type Box = [number, number, number, number];
    const hoverAt = { x: -1, y: -1, on: false };
    // Kept local to the map so hovering an airport never re-renders TripPanel or CityView.
    let hoveredAirport: Airport | null = null;
    // The name tags as last drawn, with whose they are
    const tagged: { airport: Airport; box: Box }[] = [];
    const nearest = (px: number, py: number, reach = REACH) => {
      const held = hoveredAirport;
      let best: Airport | null = null;
      let least = reach;
      // The turn of the map under the pointer
      const under = view.x + (px - size.cx) / scale();
      for (const a of airports) {
        const s = toScreen({ x: nearTo(a.lon, under), y: mapY(a.lat) });
        const d = Math.hypot(s.x - px, s.y - py) * (a === held ? STICKY : 1);
        if (d < least) {
          least = d;
          best = a;
        }
      }
      // On or just beside a dot: that one, whatever name tag (often a
      // neighbour's, which sits up and to the right of its own dot) lies there
      if (best && least <= ON_DOT) return best;
      // On a name: the airport named (the one already meant first, then the
      // tag whose middle is nearest), not whichever dot happens to be closer
      let named: Airport | null = null;
      let off = Infinity;
      for (const { airport, box } of tagged) {
        if (px < box[0] || px > box[0] + box[2] || py < box[1] || py > box[1] + box[3]) continue;
        const d = airport === held ? -1 : Math.hypot(box[0] + box[2] / 2 - px, box[1] + box[3] / 2 - py);
        if (d < off) {
          off = d;
          named = airport;
        }
      }
      return named ?? best;
    };
    const pointers = new Map<number, Pt>();
    let press: { x: number; y: number; dragging: boolean; airport: Airport | null } | null = null;
    const pinchBetween = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.hypot(a.x - b.x, a.y - b.y) });
    let pinch: ReturnType<typeof pinchBetween> | null = null;
    // The wheel scrolls the page; with Ctrl (or ⌘) held, or a trackpad pinch
    // (which the browser sends as a wheel with ctrlKey), it zooms the map
    const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    if (mac) el.parentElement?.querySelectorAll("[data-zoom-key]").forEach((k) => (k.textContent = "⌘"));
    let hintTimer = 0;
    const showHint = () => {
      const h = hint.current;
      if (!h) return;
      h.dataset.on = "";
      window.clearTimeout(hintTimer);
      hintTimer = window.setTimeout(() => delete h.dataset.on, HINT_MS);
    };
    const local = (e: PointerEvent | WheelEvent | MouseEvent): Pt => {
      elRect ??= el.getBoundingClientRect();
      return { x: e.clientX - elRect.left, y: e.clientY - elRect.top };
    };
    const down = (e: PointerEvent) => {
      if (!isDocked.current) return;
      const p = local(e);
      pointers.set(e.pointerId, p);
      el.setPointerCapture(e.pointerId);
      if (pointers.size === 1) press = { ...p, dragging: false, airport: nearest(p.x, p.y, e.pointerType === "touch" ? REACH_TOUCH : REACH) };
      else if (pointers.size === 2) {
        stopManualZoom();
        Object.assign(goal, view);
        const [a, b] = [...pointers.values()];
        pinch = pinchBetween(a, b);
        if (press) press.dragging = true;
      }
    };
    const move = (e: PointerEvent) => {
      const p = local(e);
      if (!pointers.has(e.pointerId)) {
        if (!isDocked.current || e.pointerType === "touch") return;
        Object.assign(hoverAt, p, { on: true });
        const airport = nearest(p.x, p.y);
        el.style.cursor = airport ? "pointer" : "grab";
        hoveredAirport = airport;
        return;
      }
      const was = pointers.get(e.pointerId)!;
      pointers.set(e.pointerId, p);
      if (pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const next = pinchBetween(a, b);
        if (pinch && pinch.spread > 0) {
          const s = scale(goal);
          goal.x += (pinch.x - next.x) / s;
          goal.y += (pinch.y - next.y) / s;
          zoomAt(goal.z * next.spread / pinch.spread, next.x, next.y);
          Object.assign(view, goal);
          refineManualZoom = true;
        }
        pinch = next;
        return;
      }
      if (!press) return;
      if (!press.dragging && Math.hypot(p.x - press.x, p.y - press.y) < (press.airport ? CLICK_SLACK : DRAG_FROM)) return;
      press.dragging = true;
      stopManualZoom();
      el.style.cursor = "grabbing";
      hoveredAirport = null;
      goal.x -= (p.x - was.x) / scale();
      goal.y -= (p.y - was.y) / scale();
      keepIn(goal);
      Object.assign(view, goal);
    };
    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      pinch = null;
      const p = local(e);
      if (press && !press.dragging && e.type === "pointerup") {
        // The airport the press began on, however the map or the tags have
        // moved under the pointer since
        const airport = press.airport ?? nearest(p.x, p.y, e.pointerType === "touch" ? REACH_TOUCH : REACH);
        if (airport) choose(airport);
      }
      if (pointers.size === 0) press = null;
      el.style.cursor = "grab";
    };
    const leave = () => {
      hoverAt.on = false;
      hoveredAirport = null;
    };
    const wheel = (e: WheelEvent) => {
      if (!isDocked.current) return;
      if (!e.ctrlKey && !e.metaKey) {
        showHint();
        return;
      }
      e.preventDefault();
      const p = local(e);
      const units = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? size.h : 1;
      const delta = e.deltaY * units;
      const step = Math.min(Math.log(1.7), 0.19 * Math.log1p(Math.abs(delta) / 18));
      zoom(Math.exp(-Math.sign(delta) * step), p.x, p.y);
    };
    const twice = (e: MouseEvent) => {
      if (!isDocked.current) return;
      const p = local(e);
      zoom(2, p.x, p.y);
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("pointerleave", leave);
    // On the whole map, the plane drawn over it included
    const area: HTMLElement = stage.current ?? el;
    let visible = true;
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRect.height > 0;
      setInView(visible);
    }, { threshold: [0, 0.00001] });
    visibility.observe(area);
    area.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("dblclick", twice);

    // ---- Drawing ----
    const screenView = () => g.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
    let seaGradH = -1;
    let seaGrad: CanvasGradient | null = null;

    const drawSea = () => {
      // Resize during painting so the last frame stays visible until the new one is ready.
      const width = Math.round(size.w * size.dpr);
      const height = Math.round(size.h * size.dpr);
      if (el.width !== width) el.width = width;
      if (el.height !== height) el.height = height;
      const s = scale();
      screenView();
      if (!seaGrad || seaGradH !== size.h) {
        seaGradH = size.h;
        seaGrad = g.createLinearGradient(0, 0, 0, size.h);
        seaGrad.addColorStop(0, SEA_TOP);
        seaGrad.addColorStop(1, SEA_BOTTOM);
      }
      g.fillStyle = seaGrad;
      g.fillRect(0, 0, size.w, size.h);

      // The grid: every 20°, finer when zoomed in
      const every = view.z > 5 ? 5 : view.z > 2.4 ? 10 : 20;
      g.strokeStyle = GRID;
      g.lineWidth = 1;
      g.beginPath();
      const { west, east } = shownX();
      for (let lon = Math.ceil(west / every) * every; lon <= east; lon += every) {
        const x = Math.round(size.cx + (lon - view.x) * s) + 0.5;
        if (x < 0 || x > size.w) continue;
        g.moveTo(x, 0);
        g.lineTo(x, size.h);
      }
      for (let lat = -80; lat <= 80; lat += every) {
        const y = Math.round(size.cy + (mapY(lat) - view.y) * s) + 0.5;
        if (y < 0 || y > size.h) continue;
        g.moveTo(0, y);
        g.lineTo(size.w, y);
      }
      g.stroke();
    };

    // ---- The land: painted now and then, moved and stretched in between ----
    const base = document.createElement("canvas");
    const bg = base.getContext("2d");
    const kept = { ok: false, x: 0, y: 0, k: 1, cx: 0, cy: 0, w: 0, h: 0, dpr: 1, shape: null as Shape | null };
    // The view when it last changed (starting from nowhere, so the first frame counts as a change)
    const seen = { x: Infinity, y: Infinity, k: 0, at: 0 };
    const paintLand = (shape: Shape, dpr: number) => {
      if (!bg) return;
      const k = scale();
      const padX = size.w * BASE_PAD;
      const padY = size.h * BASE_PAD;
      const W = Math.round((size.w + 2 * padX) * dpr);
      const H = Math.round((size.h + 2 * padY) * dpr);
      if (base.width !== W || base.height !== H) {
        base.width = W;
        base.height = H;
      }
      bg.setTransform(1, 0, 0, 1, 0, 0);
      bg.clearRect(0, 0, W, H);
      const s = k * dpr;
      // Only what reaches into the picture
      const wide = { west: view.x - (padX + size.cx) / k - 2, east: view.x + (size.w - size.cx + padX) / k + 2 };
      const north = view.y - (padY + size.cy) / k - 2;
      const south = view.y + (size.h - size.cy + padY) / k + 2;
      const step = 0.5 / s;
      // Each turn of the world that reaches into it, cut at its edges (a
      // shape over the edge is in the outlines twice, once each side)
      for (let n = Math.ceil((wide.west - BOX.right) / TURN); n <= Math.floor((wide.east - BOX.left) / TURN); n++) {
        const turn = n * TURN;
        bg.setTransform(s, 0, 0, s, (padX + size.cx - (view.x - turn) * k) * dpr, (padY + size.cy - view.y * k) * dpr);
        paintTurn(shape, wide.west - turn, north, wide.east - turn, south, step, k);
      }
      Object.assign(kept, { ok: true, x: view.x, y: view.y, k, cx: size.cx, cy: size.cy, w: size.w, h: size.h, dpr, shape });
    };
    const paintTurn = (shape: Shape, west: number, north: number, east: number, south: number, step: number, k: number) => {
      if (!bg) return;
      bg.save();
      bg.beginPath();
      bg.rect(BOX.left, BOX.top - 20, BOX_W, BOX_H + 20);
      bg.clip();
      bg.lineJoin = "round";
      bg.lineCap = "round";
      const land = gather(shape.land, west, north, east, south, true, step);
      const lakes = gather(shape.lakes, west, north, east, south, true, step);
      // Shallows round the coast, then the land, its waters, its borders and its ink
      bg.strokeStyle = SHORE;
      bg.lineWidth = 9 / k;
      bg.stroke(land);
      const paint = bg.createLinearGradient(0, BOX.top, 0, BOX.bottom);
      for (const [lat, tint] of LAND) paint.addColorStop(clamp((mapY(lat) - BOX.top) / BOX_H, 0, 1), tint);
      bg.fillStyle = paint;
      bg.fill(land);
      bg.strokeStyle = RIVER;
      bg.lineWidth = clamp(0.5 + 0.12 * k, 0.8, 2.2) / k;
      bg.stroke(gather(shape.rivers, west, north, east, south, false, step));
      bg.fillStyle = LAKE;
      bg.fill(lakes, "evenodd");
      bg.strokeStyle = INK;
      bg.lineWidth = 1 / k;
      bg.stroke(lakes);
      bg.strokeStyle = BORDER;
      bg.lineWidth = 0.9 / k;
      bg.stroke(gather(shape.borders, west, north, east, south, false, step));
      bg.strokeStyle = INK;
      bg.lineWidth = 1.5 / k;
      bg.stroke(land);
      bg.restore();
    };
    const drawLand = (now: number, cabin: number, previousCabin: number, zoom: "moving" | "settled" | null) => {
      const k = scale();
      if (Math.abs(k - seen.k) > 1e-6 * k || Math.abs(view.x - seen.x) * k > 0.05 || Math.abs(view.y - seen.y) * k > 0.05) {
        Object.assign(seen, { x: view.x, y: view.y, k, at: now });
      }
      const moving = now - seen.at < SETTLE;
      const fine = k / size.k0 > fineFrom;
      if (fine && !shapes.asked) {
        shapes.asked = true;
        load("world-50m", "fine");
      }
      const best = (fine && shapes.fine) || shapes.coarse;
      if (!best) return;
      // Where the kept picture falls on the screen now
      const ratio = k / kept.k;
      const padX = kept.w * BASE_PAD;
      const padY = kept.h * BASE_PAD;
      let left = size.cx + (kept.x - view.x) * k - (padX + kept.cx) * ratio;
      let top = size.cy + (kept.y - view.y) * k - (padY + kept.cy) * ratio;
      const covers = left <= 0 && top <= 0 && left + (kept.w + 2 * padX) * ratio >= size.w && top + (kept.h + 2 * padY) * ratio >= size.h;
      const fits = kept.ok && kept.w === size.w && kept.h === size.h && covers && ratio > 0.45 && ratio < 2.4;
      const finishedCabin = cabin !== previousCabin && (cabin === 0 || cabin === 1);
      const sharpen = (!moving && zoom !== "moving") || finishedCabin || zoom === "settled";
      const detail = sharpen || cabin === 1;
      if (!fits || (detail && kept.shape !== best) || (sharpen && (Math.abs(ratio - 1) > 0.004 || kept.dpr !== size.dpr))) {
        // Reuse the terrain during motion. Paint a lighter preview if a new snapshot is needed mid-gesture.
        const dpr = zoom === "moving" && !detail ? Math.min(1, size.dpr) : size.dpr;
        paintLand(detail ? best : shapes.coarse ?? best, dpr);
        left = -size.w * BASE_PAD;
        top = -size.h * BASE_PAD;
        g.drawImage(base, left, top, size.w * (1 + 2 * BASE_PAD), size.h * (1 + 2 * BASE_PAD));
        return;
      }
      g.drawImage(base, left, top, (kept.w + 2 * padX) * ratio, (kept.h + 2 * padY) * ratio);
    };

    // ---- Layers kept from frame to frame ----
    // The place names and the route network, and the airports' dots and name
    // tags, only change when the view, the window or the trip does, but take
    // many shapes and lines of text. Once their picture has stayed the same
    // for a frame it is painted into a spare canvas of its own and laid on
    // the map as one picture until it changes; while the map moves they are
    // drawn straight on, as before, at no extra cost. Each is laid in the same
    // place in the order as it was drawn, so the map comes out the same
    //
    // The pen's settings the drawing relies on: a kept layer starts from the
    // map's, and the map takes on the layer's after, as if it had been drawn there
    const PEN = ["globalAlpha", "fillStyle", "strokeStyle", "lineWidth", "lineCap", "lineJoin", "miterLimit", "font", "textAlign", "textBaseline", "lineDashOffset", "letterSpacing"] as const;
    type Pen = Record<(typeof PEN)[number], unknown>;
    const penOf = (from: CanvasRenderingContext2D) => {
      const pen = { dash: from.getLineDash() } as Partial<Pen> & { dash: number[] };
      for (const k of PEN) pen[k] = (from as unknown as Pen)[k];
      return pen;
    };
    const setPen = (to: CanvasRenderingContext2D, pen: ReturnType<typeof penOf>) => {
      for (const k of PEN) if (pen[k] !== undefined) (to as unknown as Pen)[k] = pen[k];
      to.setLineDash(pen.dash);
    };
    type Kept = { canvas: HTMLCanvasElement; pen: CanvasRenderingContext2D | null; key: string; same: number; ready: boolean; after: ReturnType<typeof penOf> | null };
    const keptLayer = (): Kept => {
      const canvas = document.createElement("canvas");
      return { canvas, pen: canvas.getContext("2d"), key: "", same: 0, ready: false, after: null };
    };
    const layers = { names: keptLayer(), places: keptLayer() };
    // `key` names everything the picture depends on
    const keep = (layer: Kept, key: string, draw: () => void) => {
      const pen = layer.pen;
      if (layer.key === key) layer.same++;
      else Object.assign(layer, { key, same: 0, ready: false });
      if (!pen || layer.same < 1) {
        draw();
        return;
      }
      if (!layer.ready) {
        if (layer.canvas.width !== el.width || layer.canvas.height !== el.height) {
          layer.canvas.width = el.width;
          layer.canvas.height = el.height;
        }
        pen.setTransform(1, 0, 0, 1, 0, 0);
        pen.clearRect(0, 0, el.width, el.height);
        pen.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
        setPen(pen, penOf(main));
        g = pen;
        try {
          draw();
        } finally {
          g = main;
        }
        layer.after = penOf(pen);
        layer.ready = true;
      }
      main.save();
      main.setTransform(1, 0, 0, 1, 0, 0);
      main.globalAlpha = 1;
      main.globalCompositeOperation = "source-over";
      main.drawImage(layer.canvas, 0, 0);
      main.restore();
      if (layer.after) setPen(main, layer.after);
    };
    const viewKey = () => `${view.x},${view.y},${view.z},${scale()},${size.w},${size.h},${size.cx},${size.cy},${size.dpr},${document.fonts.status}`;

    // ---- The wind's streaks ----
    type Streak = { lon: number; lat: number; age: number; life: number; since: number; n: number; tail: Float32Array };
    const streaks: Streak[] = [];
    const drawWind = (seconds: number, dt: number, focus: number) => {
      if (still) return;
      const s = scale();
      const full = clamp((size.w * size.h) / (lowEnd ? STREAK_AREA * 3 : STREAK_AREA), streakBounds[0], streakBounds[1]);
      const want = Math.round(full * (1 - 0.55 * focus));
      streaks.length = Math.min(streaks.length, want);
      // The part of the map in the window
      const west = view.x - size.cx / s;
      const east = view.x + (size.w - size.cx) / s;
      const north = view.y - size.cy / s;
      const south = view.y + (size.h - size.cy) / s;
      const place = (p: Streak, fresh: boolean) => {
        p.lon = west + Math.random() * (east - west);
        p.lat = invY(north + Math.random() * (south - north));
        p.life = STREAK_LIFE[0] + Math.random() * (STREAK_LIFE[1] - STREAK_LIFE[0]);
        p.age = fresh ? Math.random() * p.life : 0;
        p.since = 0;
        p.n = 0;
      };
      while (streaks.length < want) {
        const p: Streak = { lon: 0, lat: 0, age: 0, life: 1, since: 0, n: 0, tail: new Float32Array(TAIL * 2) };
        place(p, true);
        streaks.push(p);
      }
      const speed = (STREAK_SPEED / Math.sqrt(view.z)) * dt;
      const margin = 40 / s;
      const paths = TAIL_ALPHA.map(() => new Path2D());
      for (const p of streaks) {
        p.age += dt;
        p.since += dt;
        const dying = p.age > p.life;
        if (!dying) {
          const wind = windAt(p.lon, p.lat, seconds);
          p.lon += wind.u * speed;
          p.lat += wind.v * speed;
        }
        const y = mapY(p.lat);
        if (p.lon < west - margin || p.lon > east + margin || y < north - margin || y > south + margin || Math.abs(p.lat) > 84 || (dying && p.n === 0)) {
          place(p, false);
          continue;
        }
        if (p.since >= TAIL_EVERY) {
          p.since = 0;
          // Newest first; a dying streak's tail runs out instead
          const keep = dying ? p.n - 1 : Math.min(p.n, TAIL - 1);
          p.tail.copyWithin(2, 0, keep * 2);
          p.tail[0] = p.lon;
          p.tail[1] = y;
          p.n = dying ? keep : keep + 1;
        }
        let x0 = size.cx + (p.lon - view.x) * s;
        let y0 = size.cy + (y - view.y) * s;
        for (let i = dying ? 1 : 0; i < p.n; i++) {
          const x1 = size.cx + (p.tail[i * 2] - view.x) * s;
          const y1 = size.cy + (p.tail[i * 2 + 1] - view.y) * s;
          const path = paths[Math.min(TAIL_ALPHA.length - 1, Math.floor((i * TAIL_ALPHA.length) / TAIL))];
          path.moveTo(x0, y0);
          path.lineTo(x1, y1);
          x0 = x1;
          y0 = y1;
        }
      }
      g.lineWidth = 1.4;
      g.lineCap = "round";
      paths.forEach((path, i) => {
        g.strokeStyle = `rgba(255, 255, 255, ${TAIL_ALPHA[i]})`;
        g.stroke(path);
      });
    };

    const drawNames = () => {
      const pen = g as CanvasRenderingContext2D & { letterSpacing?: string };
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (const l of LABELS) {
        const fade = l.sea ? 1 - smooth(view.z, 6, 9) : 1 - smooth(view.z, 4, 6);
        if (fade <= 0.01) continue;
        const px = clamp((l.sea ? 10 : 11.5) * Math.sqrt(scale() / 2.6), 8, 22);
        g.font = l.sea ? `italic 500 ${px}px ${family}` : `800 ${px}px ${family}`;
        pen.letterSpacing = `${(l.sea ? 0.42 : 0.24) * px}px`;
        g.globalAlpha = fade * (l.sea ? 0.8 : 0.6);
        g.fillStyle = l.sea ? "#E4F0FB" : INK;
        for (const turn of turnsOver(l.lon, l.lon, 200)) {
          const at = toScreen({ x: l.lon + turn, y: mapY(l.lat) });
          l.text.split("\n").forEach((line, i, all) => g.fillText(line, at.x, at.y + (i - (all.length - 1) / 2) * px * 1.25));
        }
      }
      pen.letterSpacing = "0px";
      g.globalAlpha = 1;
    };

    // A curve in map units, on every turn of the map where it shows
    const trace = (r: Route, from: number, to: number) => {
      const steps = 40;
      const lo = Math.min(r.a.x, r.b.x, r.c.x);
      const hi = Math.max(r.a.x, r.b.x, r.c.x);
      for (const turn of turnsOver(lo, hi, 20)) {
        for (let i = 0; i <= steps; i++) {
          const p = along(r, from + ((to - from) * i) / steps);
          const s = toScreen({ x: p.x + turn, y: p.y });
          if (i === 0) g.moveTo(s.x, s.y);
          else g.lineTo(s.x, s.y);
        }
      }
    };
    const network = NETWORK.map((pair) => {
      const [a, b] = pair.split("-").map((code) => byCode.get(code));
      return a && b ? makeRoute(spot(a), spot(b)) : null;
    }).filter((r): r is Route => !!r).map((r) => {
      const path = new Path2D();
      path.moveTo(r.a.x, r.a.y);
      for (let i = 1; i <= 40; i++) {
        const p = along(r, i / 40);
        path.lineTo(p.x, p.y);
      }
      return { path, west: Math.min(r.a.x, r.b.x, r.c.x), east: Math.max(r.a.x, r.b.x, r.c.x) };
    });
    const drawNetwork = () => {
      g.strokeStyle = "rgba(255, 255, 255, 0.55)";
      g.lineWidth = 1.2;
      g.setLineDash([1, 5]);
      g.lineCap = "round";
      const path = new Path2D();
      const s = scale();
      const matrix = new DOMMatrix([s, 0, 0, s, 0, size.cy - view.y * s]);
      for (const route of network) for (const turn of turnsOver(route.west, route.east, 20)) {
        matrix.e = size.cx + (turn - view.x) * s;
        path.addPath(route.path, matrix);
      }
      g.stroke(path);
      g.setLineDash([]);
    };

    const ribbonWidth = () => clamp(4.5 * view.z ** 0.35, 4.5, 9);
    const strokeRibbon = (path: () => void) => {
      g.lineCap = "round";
      g.lineJoin = "round";
      g.beginPath();
      path();
      g.strokeStyle = MAGENTA_DEEP;
      g.lineWidth = ribbonWidth();
      g.save();
      g.translate(1.2, 1.8);
      g.stroke();
      g.restore();
      g.strokeStyle = MAGENTA;
      g.stroke();
    };

    // The 3D plane's length (px), by the zoom; smaller as it lands (0..1)
    const planeLength = (landed: number, camera = view) => clamp(30 * camera.z ** 0.3, 30, 52) * (1 - 0.35 * landed) * PLANE_LENGTH;

    // The flat plane, or (`shadow`) the shadow of it or of the 3D one
    const drawPlane = (at: Pt, heading: number, size_: number, alpha: number, shadow?: "flat" | "airliner") => {
      if (alpha <= 0.01) return;
      g.save();
      g.globalAlpha = alpha;
      g.translate(at.x, at.y);
      g.rotate(heading + Math.PI / 2);
      g.scale(size_ / 24, size_ / 24);
      g.translate(-12, -12);
      g.lineJoin = "round";
      if (shadow === "airliner") {
        g.fillStyle = INK;
        g.fill(plane.airliner);
        g.restore();
        return;
      }
      g.lineWidth = 2.2;
      // Each piece outlined then filled, back to front, so the body's fill
      // covers where the wings and tail join it and one outline goes round all
      g.strokeStyle = INK;
      for (const [piece, fill] of [
        [plane.tail, MAGENTA],
        [plane.wings, CREAM],
        [plane.engines, MAGENTA],
        [plane.body, CREAM],
      ] as const) {
        g.stroke(piece);
        g.fillStyle = shadow ? INK : fill;
        g.fill(piece);
      }
      if (!shadow) {
        g.fillStyle = INK;
        g.fill(plane.screen);
        // A stripe down its back
        g.lineWidth = 1.1;
        g.lineCap = "round";
        g.strokeStyle = MAGENTA;
        g.beginPath();
        g.moveTo(12, 9);
        g.lineTo(12, 18.5);
        g.stroke();
      }
      g.restore();
    };

    // A flight's time and length on its arc, in the hero's ticket-stub style
    // (the "next stop" tag): the time on a magenta stub, the distance and any
    // stop on a cream one, in the name tags' lettering. Placed before the
    // names are drawn, which make way for it: on the line, from the middle
    // out, clear of the plane where it ends up and of the two chosen names;
    // failing that, off the line's middle, further each round
    const FACTS_TALL = 22;
    const FACTS_PAD = 8;
    const factsFont = () => `italic 700 11px ${family}`;
    const widths = new Map<string, number>();
    const clearWidths = () => {
      widths.clear();
      layers.places.ready = false;
    };
    document.fonts.addEventListener("loadingdone", clearWidths);
    const textWidth = (text: string) => {
      const key = `${g.font}|${g.letterSpacing}|${text}`;
      const cached = widths.get(key);
      if (cached !== undefined) return cached;
      const width = g.measureText(text).width;
      widths.set(key, width);
      return width;
    };
    type FactsTag = { time: string; rest: string; wTime: number; w: number; spots: Pt[] };
    let factsTag: FactsTag | null = null;
    const placeFacts = (route: Route | null, facts: ReturnType<typeof tripFacts> | null): FactsTag | null => {
      if (!route || !facts) return null;
      const h = Math.floor(facts.minutes / 60);
      const m = facts.minutes % 60;
      const time = `~${h ? `${h}H ` : ""}${h ? String(m).padStart(2, "0") : m}M`;
      const rest = `${Math.round(facts.km).toLocaleString("en-US")} KM${facts.stops ? " · 1 STOP" : ""}`;
      const pen = g as CanvasRenderingContext2D & { letterSpacing?: string };
      g.save();
      g.font = factsFont();
      pen.letterSpacing = "0.5px";
      const wTime = Math.ceil(textWidth(time)) + 2 * FACTS_PAD;
      const w = wTime + Math.ceil(textWidth(rest)) + 2 * FACTS_PAD;
      g.restore();
      const tall = FACTS_TALL;
      const meets = (x: number, y: number, [bx, by, bw, bh]: Box) => x - 4 < bx + bw && bx < x + w + 4 && y - 4 < by + bh && by < y + tall + 4;
      // The plane, where it ends up (over the far end), drawn over the map
      const planeR = 0.55 * planeLength(0);
      const trip = getTrip();
      const spots: Pt[] = [];
      for (const turn of turnsOver(Math.min(route.a.x, route.b.x), Math.max(route.a.x, route.b.x), w)) {
        const start = toScreen({ x: route.a.x + turn, y: route.a.y });
        const end = toScreen({ x: route.b.x + turn, y: route.b.y });
        const keep: Box[] = [[end.x - planeR, end.y - planeR, 2 * planeR, 2 * planeR], [start.x - 8, start.y - 8, 16, 16]];
        if (trip.to) keep.push(tagBox(`${trip.to.city} (${trip.to.code})`.toUpperCase(), end, true));
        if (trip.from) keep.push(tagBox(`${trip.from.city} (${trip.from.code})`.toUpperCase(), start, true));
        // Up the map, the way the arc bows (routeBetween)
        const top = toScreen({ x: route.c.x + turn, y: route.c.y });
        const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
        const bow = Math.hypot(top.x - mid.x, top.y - mid.y);
        const up = bow > 1 ? { x: (top.x - mid.x) / bow, y: (top.y - mid.y) / bow } : { x: 0, y: -1 };
        // How far the tag must move along `dir` to come off a point
        const off = (dir: Pt) => Math.abs(dir.y) * (tall / 2 + 6) + Math.abs(dir.x) * (w / 2 + 6);
        const tries: Pt[] = [];
        for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74]) {
          const p = along(route, t);
          tries.push(toScreen({ x: p.x + turn, y: p.y }));
        }
        const middle = tries[0];
        for (const k of [1, 1.6, 2.2, 3]) {
          for (const turnBy of [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1]) {
            const a = turnBy * Math.PI;
            const dir = { x: up.x * Math.cos(a) - up.y * Math.sin(a), y: up.x * Math.sin(a) + up.y * Math.cos(a) };
            const d = off(dir) * k;
            tries.push({ x: middle.x + dir.x * d, y: middle.y + dir.y * d });
          }
        }
        let spot: Pt | null = null;
        for (const s of tries) {
          const at = { x: Math.round(s.x - w / 2), y: Math.round(s.y - tall / 2) };
          if (!keep.some((box) => meets(at.x, at.y, box))) {
            spot = at;
            break;
          }
        }
        spot ??= { x: Math.round(middle.x - w / 2), y: Math.round(middle.y - tall / 2) };
        if (spot.x > size.w || spot.x + w < 0 || spot.y > size.h || spot.y + tall < 0) continue;
        spots.push(spot);
      }
      return { time, rest, wTime, w, spots };
    };

    const drawFacts = (tag: FactsTag, alpha: number) => {
      if (alpha <= 0.01) return;
      const { time, rest, wTime, w } = tag;
      const wRest = w - wTime;
      const tall = FACTS_TALL;
      const pen = g as CanvasRenderingContext2D & { letterSpacing?: string };
      g.save();
      g.font = factsFont();
      pen.letterSpacing = "0.5px";
      g.globalAlpha = alpha;
      for (const { x, y } of tag.spots) {
        // The shadow, then the two stubs, then one outline round both
        g.fillStyle = MAGENTA_DEEP;
        g.fillRect(x + 2.5, y + 2.5, w, tall);
        g.fillStyle = MAGENTA;
        g.fillRect(x, y, wTime, tall);
        g.fillStyle = CREAM;
        g.fillRect(x + wTime, y, wRest, tall);
        g.strokeStyle = INK;
        g.lineWidth = 1.5;
        g.strokeRect(x + 0.5, y + 0.5, w - 1, tall - 1);
        g.beginPath();
        g.moveTo(x + wTime + 0.5, y);
        g.lineTo(x + wTime + 0.5, y + tall);
        g.stroke();
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillStyle = CREAM;
        g.fillText(time, x + wTime / 2, y + tall / 2 + 0.5);
        g.fillStyle = INK;
        g.fillText(rest, x + wTime + wRest / 2, y + tall / 2 + 0.5);
      }
      g.restore();
    };

    // A name tag beside a place. Returns the room it took, so tags don't overlap
    const taken: Box[] = [];
    // The room a name tag takes, with the spacing kept round it
    const tagBox = (text: string, at: Pt, big: boolean): Box => {
      const px = big ? 12.5 : 10.5;
      g.font = `italic 700 ${px}px ${family}`;
      const w = textWidth(text) + px * 1.5;
      const h = px * 1.85;
      return [at.x + 9 - 3, at.y - h - 5 - 3, w + 6, h + 6];
    };
    const tag = (airport: Airport, text: string, at: Pt, kind: "plain" | "from" | "to" | "hover", force: boolean) => {
      const big = kind !== "plain";
      const px = big ? 12.5 : 10.5;
      const box = tagBox(text, at, big);
      const [x, y, w, h] = [box[0] + 3, box[1] + 3, box[2] - 6, box[3] - 6];
      if (!force && taken.some(([bx, by, bw, bh]) => box[0] < bx + bw && bx < box[0] + box[2] && box[1] < by + bh && by < box[1] + box[3])) return;
      taken.push(box);
      // The pill itself, without the spacing kept round it
      tagged.push({ airport, box: [x, y, w, h] });
      g.beginPath();
      g.roundRect(x, y, w, h, h / 2);
      g.fillStyle = kind === "to" ? MAGENTA : CREAM;
      g.fill();
      g.lineWidth = big ? 1.8 : 1.3;
      g.strokeStyle = kind === "from" || kind === "hover" ? MAGENTA : INK;
      if (kind === "to") g.strokeStyle = INK;
      g.stroke();
      g.fillStyle = kind === "to" ? CREAM : INK;
      g.textAlign = "left";
      g.textBaseline = "middle";
      g.fillText(text, x + px * 0.75, y + h / 2 + px * 0.06);
    };

    const drawPlaces = (on: number) => {
      const trip = getTrip();
      const flight = trip.tab === "flight";
      const to = flight ? trip.to : trip.stay;
      const from = flight ? trip.from : null;
      const r = clamp(2.6 * view.z ** 0.45, 2.6, 6.5);
      taken.length = 0;
      tagged.length = 0;
      const seen = (s: Pt) => s.x > -40 && s.x < size.w + 40 && s.y > -40 && s.y < size.h + 40;
      const places: { airport: Airport; at: Pt; major: boolean }[] = [];
      for (const a of airports) for (const turn of turnsOver(a.lon, a.lon, 40)) {
        const s = toScreen({ x: a.lon + turn, y: mapY(a.lat) });
        if (!seen(s)) continue;
        const chosen = a === to || a === from;
        const major = MAJOR.has(a.code);
        places.push({ airport: a, at: s, major });
        g.beginPath();
        g.arc(s.x, s.y, r * (chosen ? 1.9 : major ? 1.5 : 1.15), 0, 7);
        g.fillStyle = CREAM;
        g.fill();
        g.lineWidth = 1.2;
        g.strokeStyle = INK;
        g.stroke();
        g.beginPath();
        g.arc(s.x, s.y, r * (chosen ? 1.05 : major ? 0.8 : 0.55), 0, 7);
        g.fillStyle = chosen || major ? MAGENTA : INK;
        g.fill();
      }
      if (on < 0.01) return;
      g.globalAlpha = on;
      // The chosen ones first, so nothing takes their room
      const each = (a: Airport, draw: (at: Pt) => void) => {
        for (const turn of turnsOver(a.lon, a.lon, 200)) draw(toScreen({ x: a.lon + turn, y: mapY(a.lat) }));
      };
      if (to && !(trip.tab === "hotel" && fly.landed > 0.5)) each(to, (at) => tag(to, `${to.city} (${to.code})`.toUpperCase(), at, "to", true));
      if (from) each(from, (at) => tag(from, `${from.city} (${from.code})`.toUpperCase(), at, "from", true));
      const hover = hoveredAirport;
      if (hover && hover !== to && hover !== from) each(hover, (at) => tag(hover, `${hover.city} (${hover.code})`.toUpperCase(), at, "hover", true));
      // The route's tag (placeFacts), which the other names make way for
      for (const { x, y } of factsTag?.spots ?? []) taken.push([x - 3, y - 3, factsTag!.w + 6, FACTS_TALL + 6]);
      for (const tier of [true, false]) {
        if (!tier && view.z < 1.8) break;
        for (const { airport, at, major } of places) {
          if (major !== tier || airport === to || airport === from || airport === hover) continue;
          tag(airport, airport.city.toUpperCase(), at, "plain", false);
        }
      }
      g.globalAlpha = 1;
    };

    // The pin on the city to stay in: a magenta drop with a bed on it
    const drawStay = (at: Pt, k: number) => {
      if (k <= 0.01) return;
      const bounce = 1 + 0.25 * Math.sin(Math.PI * k) * (1 - k);
      g.save();
      g.translate(at.x, at.y - (1 - k) * 30);
      g.scale(k * bounce, k * bounce);
      g.globalAlpha = Math.min(1, k * 2);
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(-5, -9, -15, -16, -15, -27);
      g.arc(0, -27, 15, Math.PI, 0);
      g.bezierCurveTo(15, -16, 5, -9, 0, 0);
      g.closePath();
      g.fillStyle = MAGENTA;
      g.fill();
      g.lineWidth = 1.8;
      g.strokeStyle = INK;
      g.stroke();
      // The bed: a headboard, a pillow and the frame
      g.strokeStyle = CREAM;
      g.lineWidth = 2;
      g.lineCap = "round";
      g.lineJoin = "round";
      g.beginPath();
      g.moveTo(-8, -32);
      g.lineTo(-8, -21);
      g.moveTo(-8, -25);
      g.lineTo(8, -25);
      g.lineTo(8, -21);
      g.moveTo(8, -25);
      g.lineTo(8, -28);
      g.quadraticCurveTo(8, -30, 5, -30);
      g.lineTo(-2, -30);
      g.lineTo(-2, -25);
      g.stroke();
      g.beginPath();
      g.arc(-5, -29, 1.6, 0, 7);
      g.fillStyle = CREAM;
      g.fill();
      g.restore();
    };

    const drawClouds = (seconds: number, dt: number) => {
      const near = smooth(view.z, CLOUDS_THIN[0], CLOUDS_THIN[1]);
      const alpha = CLOUD_ALPHA[0] + (CLOUD_ALPHA[1] - CLOUD_ALPHA[0]) * near;
      const s = scale();
      for (const c of clouds) {
        let fade = 1;
        if (!still) {
          const wind = windAt(c.lon + c.dx, c.lat + c.dy, seconds);
          c.dx += wind.u * CLOUD_SPEED * dt;
          c.dy += wind.v * CLOUD_SPEED * dt;
          c.age += dt;
          const out = Math.hypot(c.dx, c.dy) / CLOUD_REACH;
          if (out >= 1) c.dx = c.dy = c.age = 0;
          fade = Math.min(1, c.age / 2.5) * (1 - smooth(out, 0.6, 1));
        }
        const lat = clamp(c.lat + c.dy, -56, 82);
        const sprite = sprites.get(c.src);
        const img = sprite?.img;
        if (!sprite || !img?.complete || !img.naturalWidth) continue;
        // Above the map: further from the view's middle than what lies under
        // them. On the turns of the map either side of the middle one too
        const y = size.cy + (mapY(lat) - view.y) * s * 1.12;
        const w = (c.width * s * 0.9) / Math.sqrt(view.z);
        const h = (w * img.naturalHeight) / img.naturalWidth;
        const lon = nearTo(c.lon + c.dx, view.x);
        for (const turn of [0, -TURN, TURN]) {
          const x = size.cx + (lon + turn - view.x) * s * 1.12;
          if (x + w < 0 || x - w > size.w || y + h < 0 || y - h > size.h) continue;
          g.save();
          g.translate(x, y);
          if (c.flip) g.scale(-1, 1);
          if (sprite.shadow) {
            g.globalAlpha = 0.13 * fade;
            g.drawImage(sprite.shadow, -w / 2 + (c.flip ? -1 : 1) * w * 0.07, -h / 2 + w * 0.11, w, h);
          }
          g.globalAlpha = alpha * fade;
          g.drawImage(img, -w / 2, -h / 2, w, h);
          g.restore();
        }
      }
      g.globalAlpha = 1;
    };

    // ---- Every frame ----
    let frame = 0;
    let last = performance.now();
    // The landing, which starts when the story reaches LAND_AT and then runs
    // by the clock: 0 not begun → 1 down. `ring` is the ripple where it lands
    const landing = { begun: false, t: 0, ring: 0 };
    let under = false;
    let drawn = false;
    let zoomWind = 0;
    let lastTouchAction = "";
    const tick = (now: number) => {
      frame = 0;
      if (!runRef.current) {
        if (story.p < UNDER) under = false;
        return;
      }
      frame = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const p = story.p;
      // Not under the clouds yet: nothing to draw, and the next visit starts afresh
      if (p < UNDER - 0.01 || size.w < 2) {
        under = false;
        return;
      }
      // The city view covers the map: nothing of it shows
      if (getTrip().cityOpen) return;
      if (!under) {
        // Just come under the clouds: set out the view for what will show
        under = true;
        drawn = false;
        Object.assign(landing, { begun: false, t: 0, ring: 0 });
        Object.assign(fly, { key: "", route: null, arrivalReel: 0, landed: 0 });
        layout();
        home();
        Object.assign(view, goal);
      }
      // Still wholly hidden by the clouds: one picture is enough
      if (p < PART[0] - 0.03 && drawn) return;
      drawn = true;
      dive = DIVE_FROM + (1 - DIVE_FROM) * smooth(p, PART[0], PART[1] - 0.06);
      const trip = getTrip();
      if (!landing.begun && p >= LAND_AT) {
        landing.begun = true;
        if (still) landing.t = 1;
      }
      if (landing.begun) landing.t = Math.min(1, landing.t + dt / LAND_TIME);
      // Down: from here on the plane flies what is picked
      const on = landing.t >= 1;

      // ---- What the plane should be doing ----
      const from = trip.from ? spot(trip.from) : null;
      const to = trip.to ? spot(trip.to) : null;
      const stay = trip.stay ? spot(trip.stay) : null;
      const landfall = from ?? stay ?? spot(airports[0]);
      if (on) {
        const key = trip.tab === "flight" ? `f:${trip.from?.code}:${trip.to?.code}` : `h:${trip.stay?.code}`;
        if (key !== fly.key) {
          const firstKey = fly.key === "";
          fly.key = key;
          if (firstKey) fly.at = landfall;
          fly.facts = trip.tab === "flight" && trip.from && trip.to && trip.from !== trip.to ? tripFacts(trip.from, trip.to) : null;
          if (trip.tab === "flight" && from && to) {
            start(to, from, false);
            if (fly.route) fit(fly.route.a, fly.route.b, BOW * fly.route.length);
          } else if (trip.tab === "flight" && from) {
            if (!firstKey) start(from, null, false);
            if (!firstKey && fly.route) fly.reel = 1;
          } else if (trip.tab === "hotel" && stay) {
            start(stay, null, true);
            goal.x = nearTo(stay.x, view.x);
            goal.y = stay.y;
            goal.z = Math.max(goal.z, size.stacked ? 4 : 4.5);
            keepIn(goal);
          } else if (trip.tab === "hotel") {
            fly.lands = true;
          }
        }
      }

      // ---- The view ----
      if (still) Object.assign(view, goal);
      else if (manualZoom) {
        const t = clamp((now - manualZoom.began) / MANUAL_ZOOM_MS, 0, 1);
        if (t === 1) {
          Object.assign(view, goal);
          manualZoom = null;
        } else {
          const { from } = manualZoom;
          const progress = 1 - (1 - t) ** 3;
          view.x = from.x + (goal.x - from.x) * progress;
          view.y = from.y + (goal.y - from.y) * progress;
          // Interpolating inverse zoom keeps the point under the pointer fixed.
          view.z = 1 / ((1 - progress) / from.z + progress / goal.z);
        }
      } else {
        view.x = damp(view.x, goal.x, VIEW_EASE, dt);
        view.y = damp(view.y, goal.y, VIEW_EASE, dt);
        view.z = Math.exp(damp(Math.log(view.z), Math.log(goal.z), VIEW_EASE, dt));
      }
      const zoomState = manualZoom || pinch ? "moving" : refineManualZoom ? "settled" : null;
      zoomWind = damp(zoomWind, zoomState === "moving" ? 0.75 : 0, 20, dt);
      // The camera going in on the plane for the cabin view. Only for this
      // frame's drawing: the view underneath is left as it was, to come back to
      const rest = cabinMotion.rest;
      const previousCabin = cabinMotion.amount;
      const cabin = moveCabin(landing.begun && visible && !!rest && !!mapPlane.draw && !!mapPlane.box && trip.cabinOpen, dt, still);
      const held = rest && cabin > 0 ? { ...view } : null;
      const focus = on ? fly.at : landfall;
      const planeHeld = held ? toScreenNear(focus) : null;
      if (planeHeld && rest) {
        view.z *= clamp(CABIN_ZOOM, 1, Math.max(1, MAX_ZOOM / view.z)) ** cabin;
        const s = scale();
        const atX = planeHeld.x + (rest.x - planeHeld.x) * cabin;
        const atY = planeHeld.y + (rest.y - planeHeld.y) * cabin;
        view.x = nearTo(focus.x, view.x) - (atX - size.cx) / s;
        view.y = focus.y - (atY - size.cy) / s;
        keepIn(view);
      }
      // At the zoom it opens at, a swipe up or down still scrolls the page
      const nextTouchAction = on && Math.abs(goal.z - homeZoom()) > 0.05 ? "none" : "pan-y";
      if (nextTouchAction !== lastTouchAction) {
        lastTouchAction = nextTouchAction;
        el.style.touchAction = nextTouchAction;
      }

      // A flight keeps its time while checkout covers the map.
      if (visible) {
        drawSea();
        drawLand(now, cabin, previousCabin, zoomState);
        drawWind(now / 1000, dt, Math.max(cabin, zoomWind));
        const key = viewKey();
        keep(layers.names, key, () => {
          drawNames();
          drawNetwork();
        });
        drawClouds(now / 1000, dt);
        factsTag = fly.facts && !fly.lands ? placeFacts(fly.route, fly.facts) : null;
        keep(
          layers.places,
          `${key}|${trip.tab}|${trip.from?.code}|${trip.to?.code}|${trip.stay?.code}|${hoveredAirport?.code}|${fly.landed > 0.5}|${factsTag?.spots.map((p) => `${p.x},${p.y}`).join(";")}`,
          () => drawPlaces(1),
        );
      }

      // ---- The ribbon and the plane ----
      // It comes in from the top right, across the top of the map (clear of
      // the panel), and turns down and back onto where the visitor is
      const approach = (end: Pt) => [
        { x: end.x + size.w * 0.7, y: Math.min(-110, end.y - size.h * 0.75) },
        { x: end.x + size.w * 0.3, y: end.y - size.h * 0.62 },
        { x: end.x - size.w * 0.12, y: end.y - size.h * 0.3 },
        end,
      ];
      const end = toScreenNear(landfall);
      const sweep = approach(end);
      // If Cabin opens during the approach, lift the aircraft from its path in the original view.
      const baseSweep = held && !on ? approach(toScreenNear(landfall, held)) : sweep;
      const onSweep = (t: number, path = sweep): Pt => {
        const u = 1 - t;
        return {
          x: u ** 3 * path[0].x + 3 * u * u * t * path[1].x + 3 * u * t * t * path[2].x + t ** 3 * path[3].x,
          y: u ** 3 * path[0].y + 3 * u * u * t * path[1].y + 3 * u * t * t * path[2].y + t ** 3 * path[3].y,
        };
      };
      // Quick at first, settling as it comes down
      const arrived = 1 - (1 - landing.t) ** 2.2;
      // The ribbon it came in on is reeled in once it is down
      if (on) fly.arrivalReel = Math.min(1, fly.arrivalReel + dt / (REEL_TIME * 1.6));
      if (visible && arrived > 0.002 && fly.arrivalReel < 1) {
        strokeRibbon(() => {
          for (let i = 0; i <= 48; i++) {
            const s = onSweep(fly.arrivalReel + ((arrived - fly.arrivalReel) * i) / 48);
            if (i === 0) g.moveTo(s.x, s.y);
            else g.lineTo(s.x, s.y);
          }
        });
      }
      // The ripple where it touches down
      if (on && landing.ring < 1 && !still) {
        landing.ring = Math.min(1, landing.ring + dt / 0.8);
        if (visible) {
          g.beginPath();
          g.arc(end.x, end.y, 10 + 44 * (1 - (1 - landing.ring) ** 2), 0, 7);
          g.strokeStyle = MAGENTA;
          g.globalAlpha = 1 - landing.ring;
          g.lineWidth = 3;
          g.stroke();
          g.globalAlpha = 1;
        }
      }

      let planeAt = onSweep(arrived, baseSweep);
      const earlier = onSweep(arrived - 0.02, baseSweep);
      let heading = Math.atan2(planeAt.y - earlier.y, planeAt.x - earlier.x);
      let shown = arrived > 0.002 ? 1 : 0;
      const high = 1 - arrived;
      if (!on) {
        fly.heading = heading;
        fly.at = landfall;
      }
      if (on) {
        const route = fly.route;
        if (route) {
          fly.t = still ? 1 : Math.min(1, fly.t + dt / fly.time);
          const t = smooth(fly.t, 0, 1);
          const done = fly.t >= 1;
          if (done && fly.lands) fly.reel = Math.min(1, fly.reel + dt / REEL_TIME);
          if (visible && fly.reel < 1 && t > fly.reel) strokeRibbon(() => trace(route, fly.reel, t));
          // Its time and length, on the top of the arc once the plane is past it
          if (visible && factsTag) drawFacts(factsTag, still ? 1 : smooth(fly.t, 0.45, 0.7));
          const here = along(route, t);
          const ahead = along(route, Math.min(1, t + 0.01));
          const behind = along(route, Math.max(0, t - 0.01));
          fly.heading = Math.atan2(ahead.y - behind.y, ahead.x - behind.x);
          fly.at = here;
          fly.landed = damp(fly.landed, done && fly.lands ? 1 : 0, 6, dt);
          planeAt = toScreenNear(fly.at);
          heading = fly.heading;
        } else {
          fly.landed = damp(fly.landed, fly.lands && trip.tab === "hotel" && !!stay ? 1 : 0, 6, dt);
          planeAt = toScreenNear(fly.at);
          heading = fly.heading;
        }
        shown = 1 - fly.landed;
      }
      if (!visible) {
        if (held) Object.assign(view, held);
        return;
      }
      if (stay && trip.tab === "hotel") drawStay(toScreenNear(stay), on ? fly.landed : 0);
      const bob = still || !on ? 0 : Math.sin(now / 520) * 1.5;
      const planeSize = planeLength(fly.landed, held ?? view) / PLANE_LENGTH;
      // Its shadow on the map, which it comes down to meet and then flies just over
      const off = SHADOW + high * LAND_SHADOW;
      // The plane itself is the 3D one, over the map (MapPlane.tsx); a flat
      // one stands in until it is ready
      const flatAt = held && on ? toScreenNear(fly.at, held) : planeAt;
      Object.assign(mapPlane, { x: flatAt.x, y: flatAt.y + bob, bob, heading, length: planeSize * PLANE_LENGTH * (1 + LAND_HEIGHT * high), alpha: shown, high });
      cabinMotion.updateLabels?.(cabin, dt);
      const in3d = mapPlane.draw?.({ dt, seconds: now / 1000, width: size.w, height: size.h, dpr: Math.min(2, size.dpr), still }) ?? false;
      if (in3d && cabin > 0) {
        const lift = mapPlane.lift;
        const fall = off + cabin * CABIN_SHADOW * lift.length;
        drawPlane({ x: lift.x + fall * 0.7, y: lift.y + fall }, lift.heading, (lift.length / PLANE_LENGTH) * (1 + CABIN_SHADOW_GROWS * cabin), 0.2 * shown, "airliner");
      } else {
        drawPlane({ x: planeAt.x + off * 0.7, y: planeAt.y + off }, heading, planeSize * (1 + 0.5 * LAND_HEIGHT * high), 0.2 * shown * (1 - high * 0.5), in3d ? "airliner" : "flat");
        if (!in3d) drawPlane({ x: planeAt.x, y: planeAt.y + bob }, heading, planeSize * (1 + LAND_HEIGHT * high), shown);
      }
      if (held) Object.assign(view, held);
    };
    const sync = () => {
      if (runRef.current) {
        if (!frame) {
          last = performance.now();
          frame = requestAnimationFrame(tick);
        }
      } else {
        if (frame) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
        if (story.p < UNDER) under = false;
      }
    };
    syncLoop.current = sync;
    window.addEventListener("scroll", clearElRect, { passive: true });
    sync();

    return () => {
      live = false;
      gone = true;
      syncLoop.current = null;
      startAssets.current = null;
      cancelAnimationFrame(frame);
      outlineWorker?.terminate();
      if (outlineWorkerUrl) URL.revokeObjectURL(outlineWorkerUrl);
      pendingShapes.clear();
      stopDive();
      window.clearTimeout(hintTimer);
      window.removeEventListener("scroll", clearElRect);
      watch.disconnect();
      visibility.disconnect();
      document.fonts.removeEventListener("loadingdone", clearWidths);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("pointerleave", leave);
      area.removeEventListener("wheel", wheel);
      el.removeEventListener("dblclick", twice);
    };
  }, [airports, byCode]);

  const button =
    "grid size-9 place-items-center border-[1.5px] border-navy bg-cream-light font-display text-lg font-bold leading-none text-navy transition-colors hover:bg-magenta hover:text-cream";
  const hide = { visibility: shown ? "visible" : "hidden" } as const;
  return (
    <div ref={stage} className="absolute inset-0 overflow-hidden">
      <canvas ref={canvas} aria-hidden style={hide} className={`absolute inset-0 h-full w-full ${docked ? "cursor-grab" : "pointer-events-none"}`} />
      {/* Mounted once the map first shows, so its model loads behind the clouds */}
      {mountPlane && <MapPlane on={shown && !inCity && inView} />}

      {/* The section's title is on the ticket (TripPanel.tsx); nothing sits on the map itself */}

      {/* A drawn compass rose in the corner, beside the zoom buttons (wide windows only) */}
      {/* eslint-disable-next-line @next/next/no-img-element -- a small decoration, served as is */}
      <img
        aria-hidden
        alt=""
        src="/art/compass-rose.webp"
        className="pointer-events-none absolute bottom-[2.1rem] left-[5.4rem] z-[2] hidden h-[6.5rem] w-auto select-none opacity-90 transition-opacity duration-300 [@media(min-aspect-ratio:5/4)]:block"
        style={{ ...hide, opacity: free ? 0.9 : 0 }}
      />

      <div
        inert={!free}
        className="absolute z-[2] left-3 top-[9.6rem] flex flex-col gap-1 transition-opacity duration-300 [@media(min-aspect-ratio:5/4)]:bottom-8 [@media(min-aspect-ratio:5/4)]:left-8 [@media(min-aspect-ratio:5/4)]:top-auto"
        style={{ ...hide, opacity: free ? 1 : 0 }}
      >
        <button type="button" aria-label="Zoom in" className={button} onClick={() => controls.current.zoom(1.7)}>
          +
        </button>
        <button type="button" aria-label="Zoom out" className={button} onClick={() => controls.current.zoom(1 / 1.7)}>
          −
        </button>
        <button type="button" aria-label="Back to where you are" className={button} onClick={() => controls.current.home()}>
          <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="currentColor">
            <path d="M20.5 3.5L3 10.6l7.2 2.2 2.2 7.2z" />
          </svg>
        </button>
      </div>

      <p
        aria-hidden
        className="pointer-events-none absolute z-[2] bottom-7 left-[calc((100%-min(29rem,40vw)-5vw)/2)] hidden -translate-x-1/2 items-center gap-3 whitespace-nowrap border-[1.5px] border-navy bg-cream-light px-4 py-1.5 font-display text-[0.68rem] font-bold uppercase italic tracking-[0.08em] text-navy transition-opacity duration-300 [@media(min-aspect-ratio:5/4)]:flex"
        style={{ ...hide, opacity: free ? 1 : 0 }}
      >
        Drag to explore <i className="size-1 rounded-full bg-magenta" /> Click a city to plan <i className="size-1 rounded-full bg-magenta" />{" "}
        <span>
          <span data-zoom-key>Ctrl</span> + scroll to zoom
        </span>
      </p>

      {/* Shown for a moment when the wheel scrolls the page over the map, so
          the visitor learns how to zoom it instead */}
      <p
        ref={hint}
        aria-hidden
        className="pointer-events-none absolute z-[3] left-1/2 top-[38%] flex -translate-x-1/2 -translate-y-1/2 items-center gap-2.5 whitespace-nowrap border-[1.5px] border-navy bg-cream-light px-4 py-2 font-display text-sm font-bold italic text-navy opacity-0 shadow-[4px_4px_0_var(--color-magenta)] transition-opacity duration-300 data-[on]:opacity-100 [@media(min-aspect-ratio:5/4)]:left-[calc((100%-min(29rem,40vw)-5vw)/2)] [@media(min-aspect-ratio:5/4)]:top-1/2"
      >
        Hold
        <kbd className="min-w-[2.2em] border-[1.5px] border-navy bg-magenta px-1.5 py-0.5 text-center font-display text-xs font-extrabold not-italic text-cream">
          <span data-zoom-key>Ctrl</span>
        </kbd>
        and scroll to zoom the map
      </p>
    </div>
  );
}
