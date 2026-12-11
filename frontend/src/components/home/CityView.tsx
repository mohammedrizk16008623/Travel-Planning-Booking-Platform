"use client";

// The city a hotel search was sent for, in 3D. The page keeps its shape: the
// ticket stays docked where it is (TripPanel.tsx) and its paper now lists the
// places to stay, and where the world map was, the story's own cloud deck
// blows back in over it (StoryCanvas.tsx, as the scroll down to the map, run
// backwards) and parts again on a street map of the city with every building stood up and a price
// pin on every place to stay. While it is open the wheel zooms the city;
// "World map", a tab of the ticket or Escape goes back the same way, through
// the clouds.
//
// The map is MapLibre GL (BSD-3) on OpenFreeMap's tiles with Overture's
// buildings (cityStyle.ts). The places and rooms come from
// /home-data/hotels/{CODE} (kept out of /api so it never shadows the backend's /api/hotels); the rooms and prices are demo data for now
// (data/hotels.ts).
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import type { Map as MapLibre, GeoJSONSource, MapLayerMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Airport } from "@/data/airports";
import { KIND_LABEL, roomFits, type CityStays, type PlaceKind, type Stay } from "@/data/hotels";
import { CITIES, COUNTRIES } from "@/features/hotels/format";
import { refineCityBuildings } from "./cityBuildings";
import { addFacades } from "./cityFacades";
import { cityStyle, dressCity, FONT_BOLD, OVERTURE_CATALOG, OVERTURE_LAST_KNOWN, OVERTURE_LAYERS, OVERTURE_SOURCE, overtureBuildings } from "./cityStyle";
import { Choice, DateField } from "./fields";
import { STAYS_SLOT, TRIP_PANEL } from "./TripPanel";
import { VEIL_CLOSE_MS } from "./story";
import { setTrip, useTrip, type StaySearchSent } from "./trip";

// The camera: the clouds part on it a little high and flat, and it settles
// down into the city as they go
const CITY_ZOOM = 15.5;
const CITY_PITCH = 62;
const CITY_BEARING = -18;
const FROM_ZOOM = CITY_ZOOM - 0.8;
const FROM_PITCH = 44;
const FROM_BEARING = CITY_BEARING - 12;
const SETTLE_MS = 3400;
// How far from the centre the city can be dragged (degrees)
const ROAM = 0.22;
// What is under the clouds is swapped this long after they start to close
// (ms): once they have, and the sky is back behind them
const COVER_MS = VEIL_CLOSE_MS + 120;
// The longest the clouds stay closed waiting for the city to load (ms)
const READY_WAIT = 7000;
// How long to wait for Overture's catalogue before trying the last release known (ms)
const CATALOG_WAIT = 8000;
// Time allowed for the building source to deliver its first tiles (ms).
const BUILDINGS_WAIT = 12000;
const STAY_HOVER_MS = 110;

const loadCityMap = () => Promise.all([import("maplibre-gl"), import("pmtiles")]);

// The address of Overture's newest building tiles, asked for once a visit;
// the last release known if the catalogue cannot be reached
let newest: Promise<string> | null = null;
const latestBuildings = () =>
  (newest ??= fetch(OVERTURE_CATALOG, { signal: AbortSignal.timeout(CATALOG_WAIT) })
    .then((res) => res.json())
    .then((catalog: { latest?: string }) => overtureBuildings(catalog.latest && /^[\d.-]+$/.test(catalog.latest) ? catalog.latest : OVERTURE_LAST_KNOWN))
    .catch(() => overtureBuildings(OVERTURE_LAST_KNOWN)));
let pmtilesOn = false;

const MAGENTA = "#E2287E";
const NAVY = "#232A4D";
const CREAM = "#F8EEE1";
const LAVENDER = "#CDC7DF";

type Kind = PlaceKind | "all";

// Search bilingual street names without making accent marks, Arabic vowel
// marks or the common forms of alef part of the match.
const searchKey = (text: string) => text.normalize("NFKD").toLowerCase().replace(/[\p{M}ـ]/gu, "").replace(/ى/g, "ي").trim();

// Nearby searches use a 1 km radius around points in the Cairo snapshot.
const CAIRO_AREAS = [
  { name: "Tahrir Square", lon: 31.23573, lat: 30.04439 },
  { name: "Garden City", lon: 31.230676, lat: 30.03872 },
  { name: "Zamalek", lon: 31.219326, lat: 30.061478 },
];

const GUESTS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => [n, String(n)] as const);
const ROOMS = [1, 2, 3, 4].map((n) => [n, String(n)] as const);

const money = (n: number) => `$${n.toLocaleString("en-US")}`;

// Booking goes to the hotel search (/hotels) for this city and these dates. A city outside the official list (GEN-12) falls back to
// its country, then to the plain search.
function realSearch(city: Airport, search: { checkIn: string; checkOut: string; guests: number; rooms: number }): string {
  const match = CITIES.find((c) => c.name.toLowerCase() === city.city.toLowerCase());
  const country = COUNTRIES.find((c) => c.name.toLowerCase() === city.country.toLowerCase());
  const q = new URLSearchParams();
  if (match) q.set("where", `city:${match.id}`);
  else if (country) q.set("where", `country:${country.code}`);
  if (search.checkIn) q.set("checkIn", search.checkIn);
  if (search.checkOut) q.set("checkOut", search.checkOut);
  q.set("guests", String(search.guests));
  q.set("rooms", String(search.rooms));
  return `/hotels?${q}`;
}
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export default function CityView({ live }: { live: boolean }) {
  const trip = useTrip();
  // The search wanted, and the one on show: when they differ the clouds
  // close, and what is under them is swapped once they have
  const want = live ? trip.search : null;
  const [shown, setShown] = useState<StaySearchSent | null>(null);
  const [loaded, setLoaded] = useState(false);
  const closed = want !== shown || (!!want && !loaded);

  useEffect(() => {
    if (!want) return;
    void loadCityMap().catch(() => {});
    void latestBuildings();
  }, [want]);

  useEffect(() => {
    if (trip.search && !live) setTrip({ search: null });
  }, [live, trip.search]);

  useEffect(() => {
    if (want === shown) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = window.setTimeout(
      () => {
        setLoaded(false);
        setShown(want);
      },
      still ? 0 : COVER_MS,
    );
    return () => window.clearTimeout(t);
  }, [want, shown]);

  // The story's clouds close over the map while the two differ (StoryCanvas.tsx)
  useEffect(() => {
    setTrip({ veil: closed });
  }, [closed]);
  // The ticket swaps its form for the list under the clouds too, not as
  // they start to close
  useEffect(() => {
    setTrip({ stays: !!shown });
  }, [shown]);

  // Pause the covered world map until the city is removed.
  useEffect(() => {
    setTrip({ cityOpen: !!shown });
  }, [shown]);

  if (!shown) return null;
  // Under the story's canvas while its clouds are over it (z 4), and over
  // the world map and its controls
  return (
    <div className="pointer-events-none absolute inset-0 z-[3]">
      <City key={shown.city.code} sent={shown} open={want === shown} onLoaded={() => setLoaded(true)} />
    </div>
  );
}

// ---- The city ----

function City({ sent, open, onLoaded }: { sent: StaySearchSent; open: boolean; onLoaded: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  // The ticket's paper, where the list goes (TripPanel.tsx; there before this mounts)
  const [slot] = useState(() => document.getElementById(STAYS_SLOT));
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  // The search, which can be changed here
  const [search, setSearch] = useState({ checkIn: sent.checkIn, checkOut: sent.checkOut, guests: sent.guests || 2, rooms: sent.rooms || 1 });
  const [data, setData] = useState<CityStays | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>("all");
  const [query, setQuery] = useState("");
  const [areaName, setAreaName] = useState("");
  const [priceOrder, setPriceOrder] = useState(false);
  const [onlyFree, setOnlyFree] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [satellite, setSatellite] = useState(false);
  const hoverDelay = useRef(0);
  const previewStay = useCallback((id: string | null) => {
    window.clearTimeout(hoverDelay.current);
    hoverDelay.current = window.setTimeout(() => setHover(id), STAY_HOVER_MS);
  }, []);
  useEffect(() => () => window.clearTimeout(hoverDelay.current), []);

  const close = () => setTrip({ search: null });
  const book = realSearch(sent.city, search);

  // ---- The stays ----
  useEffect(() => {
    const q = new URLSearchParams({ guests: String(search.guests), rooms: String(search.rooms) });
    if (search.checkIn) q.set("checkIn", search.checkIn);
    if (search.checkOut) q.set("checkOut", search.checkOut);
    const ask = new AbortController();
    fetch(`/home-data/hotels/${sent.city.code}?${q}`, { signal: ask.signal })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error ?? "Could not load places to stay");
        setData(body as CityStays);
        setError(null);
        // The dates the server settled on, so the fields show them
        setSearch((s) => (s.checkIn === body.search.checkIn && s.checkOut === body.search.checkOut ? s : { ...s, checkIn: body.search.checkIn, checkOut: body.search.checkOut }));
      })
      .catch((e: Error) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => ask.abort();
  }, [sent.city.code, search]);

  const stays = useMemo(() => {
    const words = searchKey(query).split(/\s+/);
    const area = CAIRO_AREAS.find((a) => a.name === areaName);
    const matches = (data?.stays ?? []).filter((s) => {
      if ((kind !== "all" && s.kind !== kind) || (onlyFree && s.from === null)) return false;
      if (area && Math.hypot((s.lon - area.lon) * Math.cos(area.lat * Math.PI / 180), s.lat - area.lat) * 111.32 > 1) return false;
      const address = searchKey(`${s.name} ${s.street ?? ""}`);
      return words.every((word) => address.includes(word));
    });
    return priceOrder ? matches.sort((a, b) => (a.from ?? Infinity) - (b.from ?? Infinity)) : matches;
  }, [data, kind, onlyFree, query, priceOrder, areaName]);
  const kinds = [...new Set((data?.stays ?? []).map((s) => s.kind))];
  const chosen = data?.stays.find((s) => s.id === picked) ?? null;
  const pins = useMemo(() => stays.map((s, i) => ({
    type: "Feature" as const,
    id: i,
    geometry: { type: "Point" as const, coordinates: [s.lon, s.lat] },
    properties: { id: s.id, label: s.from === null ? "Full" : money(s.from), free: s.from !== null, rank: (s.stars ?? 0) * -10 + (s.from === null ? 100 : 0) },
  })), [stays]);

  // The clouds are told once, when the city is ready to be seen (or cannot be)
  const told = useRef(false);
  const loadedLatest = useRef(onLoaded);
  useEffect(() => {
    loadedLatest.current = onLoaded;
  });
  const tell = () => {
    if (told.current) return false;
    told.current = true;
    loadedLatest.current();
    return true;
  };
  const tellLatest = useRef(tell);
  useEffect(() => {
    tellLatest.current = tell;
  });

  // ---- The map ----
  const still = useRef(false);
  // Whether the photo view is on, and the pass over the loaded buildings, for the map's own handlers
  const photoOn = useRef(false);
  const buildingWork = useRef<ReturnType<typeof refineCityBuildings> | null>(null);
  useEffect(() => {
    const timeout = window.setTimeout(() => tellLatest.current(), READY_WAIT);
    return () => window.clearTimeout(timeout);
  }, []);
  const centreLon = data?.centre.lon ?? (error ? sent.city.lon : null);
  const centreLat = data?.centre.lat ?? (error ? sent.city.lat : null);
  useEffect(() => {
    const el = box.current;
    if (!el || centreLon === null || centreLat === null) return;
    let gone = false;
    let made: MapLibre | null = null;
    let check = 0;
    const centre: [number, number] = [centreLon, centreLat];
    loadCityMap()
      .then(([lib, pmtiles]) => {
        if (gone) return;
        lib.setWorkerUrl("/vendor/maplibre-gl-worker.mjs");
        // Overture's buildings are one big file read a piece at a time
        if (!pmtilesOn) {
          const protocol = new pmtiles.Protocol();
          lib.addProtocol("pmtiles", protocol.tile);
          lib.addProtocol("city-buildings", async (request, controller) => {
            const url = await latestBuildings();
            controller.signal.throwIfAborted();
            return protocol.tile({ ...request, url }, controller);
          });
          pmtilesOn = true;
        }
        const m = new lib.Map({
          container: el,
          style: cityStyle("city-buildings://latest"),
          center: centre,
          zoom: FROM_ZOOM,
          pitch: FROM_PITCH,
          bearing: FROM_BEARING,
          minZoom: 11,
          maxZoom: 18.5,
          maxPitch: 75,
          attributionControl: { compact: true },
          cancelPendingTileRequestsWhileZooming: false,
          canvasContextAttributes: { antialias: true },
        });
        made = m;
        map.current = m;
        // Overture's buildings are checked on: if none have come in a while
        // after the map loads, or its file cannot be read at all, the map is
        // drawn again with OpenFreeMap's own (sparser) buildings
        let seen = false;
        let plain = false;
        const buildings = refineCityBuildings(m, sent.city.code, () => photoOn.current, () => {
          seen = true;
        });
        buildingWork.current = buildings;
        const fallBack = () => {
          if (gone || seen || plain) return;
          if (m.getSource(OVERTURE_SOURCE) && m.querySourceFeatures(OVERTURE_SOURCE, { sourceLayer: OVERTURE_LAYERS[0] }).length) {
            seen = true;
            return;
          }
          plain = true;
          buildings.dispose();
          setReady(false);
          m.setStyle(cityStyle(null), { diff: false });
        };
        const waitForBuildings = () => {
          if (seen || plain) return;
          window.clearTimeout(check);
          check = window.setTimeout(fallBack, BUILDINGS_WAIT);
        };
        // The archive header can arrive after the street map is already up.
        // Give the building tiles their load window once their source is ready.
        m.on("sourcedata", (e) => {
          if (e.sourceId === OVERTURE_SOURCE && e.sourceDataType === "metadata") waitForBuildings();
        });
        m.on("error", (e) => {
          const { sourceId, tile } = e as { sourceId?: string; tile?: unknown };
          const aborted = "name" in e.error && e.error.name === "AbortError";
          if (sourceId === OVERTURE_SOURCE && !tile && !aborted) fallBack();
        });
        m.on("style.load", () => {
          if (gone) return;
          addFacades(m);
          addPins(m);
          if (photoOn.current) dressCity(m, true);
          // The credits start folded behind their (i), clear of the line of hints
          const credits = el.querySelector(".maplibregl-ctrl-attrib");
          credits?.classList.remove("maplibregl-compact-show");
          credits?.removeAttribute("open");
          setReady(true);
          waitForBuildings();
        });
        still.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        m.on("error", (e) => {
          // A tile that fails now and then is fine; a style that never loads is not
          if ((e as { sourceId?: string }).sourceId === "osm" && !m.getSource("osm")?.loaded()) {
            setFailed(true);
            tellLatest.current();
          }
        });
        m.on("sourcedata", (e) => {
          if (e.sourceId === "osm" && e.tile?.state === "loaded") {
            setFailed(false);
            tellLatest.current();
          }
        });
      })
      .catch(() => {
        setFailed(true);
        tellLatest.current();
      });
    return () => {
      gone = true;
      window.clearTimeout(check);
      buildingWork.current?.dispose();
      buildingWork.current = null;
      made?.remove();
      map.current = null;
    };
  }, [centreLon, centreLat, sent.city.code]);

  // The room the ticket leaves the map: beside it on wide windows, above it on narrow ones
  const panelPad = () => {
    const r = document.getElementById(TRIP_PANEL)?.getBoundingClientRect();
    if (!r) return { left: 0, top: 0, right: 0, bottom: 0 };
    const wide = window.innerWidth / window.innerHeight >= 1.25;
    return wide ? { left: 0, top: 72, right: window.innerWidth - r.left + 24, bottom: 0 } : { left: 0, top: 64, right: 0, bottom: window.innerHeight - r.top + 16 };
  };

  // Once the map and the places are in, the camera is put over the city's
  // centre (its main square or station, from the places' data, not the
  // airport); when that view has loaded the clouds part, and the camera
  // settles down into the streets as they go
  const placed = useRef(false);
  useEffect(() => {
    const m = map.current;
    if (!m || !ready || placed.current || (!data && !error)) return;
    placed.current = true;
    const c: [number, number] = data ? [data.centre.lon, data.centre.lat] : [sent.city.lon, sent.city.lat];
    m.setMaxBounds([
      [c[0] - ROAM * 1.6, c[1] - ROAM],
      [c[0] + ROAM * 1.6, c[1] + ROAM],
    ]);
    m.jumpTo({ center: c, zoom: FROM_ZOOM, pitch: FROM_PITCH, bearing: FROM_BEARING, padding: panelPad() });
    m.easeTo({ zoom: CITY_ZOOM, pitch: CITY_PITCH, bearing: CITY_BEARING, duration: still.current ? 0 : SETTLE_MS, essential: true });
  }, [ready, data, error, sent.city.lon, sent.city.lat]);

  // Keep the middle of the map clear of the ticket
  useEffect(() => {
    const m = map.current;
    const p = document.getElementById(TRIP_PANEL);
    if (!m || !p || !ready) return;
    // Setting it while the camera settles would stop it short
    const fit = () => {
      if (!m.isMoving() && placed.current) m.setPadding(panelPad());
    };
    const watch = new ResizeObserver(fit);
    watch.observe(p);
    return () => watch.disconnect();
  }, [ready]);

  // The pins follow the list's filters
  useEffect(() => {
    const src = map.current?.getSource("stays") as GeoJSONSource | undefined;
    if (!src || !ready) return;
    src.setData({ type: "FeatureCollection", features: pins });
  }, [ready, pins]);

  // The photo view: the satellite picture on the ground and the buildings in its colours
  useEffect(() => {
    const m = map.current;
    if (!m || !ready || photoOn.current === satellite) return;
    photoOn.current = satellite;
    dressCity(m, satellite);
    buildingWork.current?.refresh();
    m.triggerRepaint();
  }, [ready, satellite]);

  // Refresh the highlight's small source without rebuilding the rest of the pins.
  useEffect(() => {
    const source = map.current?.getSource("stays-highlight") as GeoJSONSource | undefined;
    if (!source || !ready) return;
    const features = pins.filter(({ properties: { id } }) => id === picked || id === hover);
    source.setData({ type: "FeatureCollection", features });
  }, [ready, pins, picked, hover]);

  // Clicks and hovers on the pins
  const pick = useCallback((id: string | null) => {
    setPicked(id);
    const s = data?.stays.find((x) => x.id === id);
    if (s) map.current?.easeTo({ center: [s.lon, s.lat], zoom: Math.max(map.current.getZoom(), 17), duration: still.current ? 0 : 700 });
  }, [data]);
  // The map's own handlers are set once, so they reach the latest pick through this
  const pickLatest = useRef(pick);
  useEffect(() => {
    pickLatest.current = pick;
  });
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const layers = ["stay-pills", "stay-dots", "stay-on"];
    const click = (e: MapLayerMouseEvent) => pickLatest.current(String(e.features?.[0]?.properties?.id ?? "") || null);
    const enter = (e: MapLayerMouseEvent) => {
      if (m.isMoving()) return;
      window.clearTimeout(hoverDelay.current);
      m.getCanvas().style.cursor = "pointer";
      setHover(String(e.features?.[0]?.properties?.id ?? "") || null);
    };
    const out = () => {
      m.getCanvas().style.cursor = "";
      setHover(null);
    };
    m.on("click", layers, click);
    m.on("mousemove", layers, enter);
    m.on("mouseleave", layers, out);
    return () => {
      m.off("click", layers, click);
      m.off("mousemove", layers, enter);
      m.off("mouseleave", layers, out);
    };
  }, [ready]);

  // Escape first leaves the room details, then the city.
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (picked) setPicked(null);
      else close();
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
    };
  }, [open, picked]);

  const nights = data?.nights ?? 1;
  const showMatches = () => {
    const m = map.current;
    if (!m || !stays.length) return;
    const lon = stays.map((s) => s.lon);
    const lat = stays.map((s) => s.lat);
    m.fitBounds([[Math.min(...lon), Math.min(...lat)], [Math.max(...lon), Math.max(...lat)]], {
      padding: 32, maxZoom: 17, duration: still.current ? 0 : 600,
    });
  };
  const chooseArea = (name: string) => {
    setAreaName(name);
    const area = CAIRO_AREAS.find((a) => a.name === name) ?? data?.centre;
    if (area) map.current?.easeTo({ center: [area.lon, area.lat], zoom: CITY_ZOOM, duration: still.current ? 0 : 550 });
  };
  const zoom = (by: number) => map.current?.easeTo({ zoom: map.current.getZoom() + by, duration: 350 });
  const tilt = () => {
    const m = map.current;
    if (m) m.easeTo({ pitch: m.getPitch() > 20 ? 0 : CITY_PITCH, bearing: m.getPitch() > 20 ? 0 : CITY_BEARING, duration: 700 });
  };
  // The same buttons as the world map's (WorldMap.tsx)
  const ctl =
    "grid size-9 place-items-center border-[1.5px] border-navy bg-cream-light font-display text-lg font-bold leading-none text-navy transition-colors hover:bg-magenta hover:text-cream";
  const chip = (on: boolean) =>
    `-skew-x-[12deg] border-[1.5px] border-navy px-2.5 py-0.5 font-display text-[0.68rem] font-extrabold uppercase italic tracking-wide transition-colors ${on ? "bg-navy text-cream" : "bg-cream-light text-navy hover:bg-cream"}`;

  // What the ticket shows while the city is open: the same stub and body as
  // the search forms (TripPanel.tsx), with the places in place of the form
  const paper = (
    <>
      <div className="ticket-stub relative px-4 pb-3 pt-3 sm:px-6 sm:pb-4 sm:pt-5">
        <button
          type="button"
          onClick={close}
          className="group mb-1.5 flex items-center gap-2 font-display text-[0.6rem] font-bold uppercase tracking-[0.18em] text-magenta hover:text-magenta-deep sm:mb-2 sm:text-[0.66rem]"
        >
          <svg aria-hidden viewBox="0 0 20 12" className="h-[0.8em] w-[1.35em] rotate-180 transition-transform group-hover:-translate-x-0.5" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M0 6h17M12 1l5 5-5 5" />
          </svg>
          World map
        </button>
        <h2 className="truncate font-display text-[1.35rem] font-extrabold italic leading-none tracking-[-0.03em] text-navy sm:text-[1.9rem]">Stays in {sent.city.city}</h2>
        <p className="mt-1 text-[0.8rem] font-medium text-navy/65 sm:mt-1.5 sm:text-sm">
          {error ??
            (data
              ? `${stays.length} ${stays.length === 1 ? "place" : "places"} · ${day(data.search.checkIn)} – ${day(data.search.checkOut)} · ${nights} ${nights === 1 ? "night" : "nights"}`
              : "Finding places to stay…")}
        </p>
        <Link href={book} className="mt-1 inline-block font-display text-[0.62rem] font-bold uppercase tracking-[0.16em] text-navy/55 underline-offset-4 hover:text-magenta hover:underline sm:text-[0.66rem]">
          Book a hotel →
        </Link>
      </div>
      <div className="ticket-body relative px-4 pb-6 pt-3 sm:px-6 sm:pb-7 sm:pt-4">
        <div className="grid grid-cols-[1fr_1fr_3.6rem_3.6rem] gap-1.5">
          <Small label="Check in">
            <DateField label="Check in" value={search.checkIn} onChange={(v) => setSearch((s) => ({ ...s, checkIn: v, checkOut: s.checkOut > v ? s.checkOut : "" }))} required className="city-input" />
          </Small>
          <Small label="Check out">
            <DateField label="Check out" value={search.checkOut} min={search.checkIn} onChange={(v) => setSearch((s) => ({ ...s, checkOut: v }))} required className="city-input" />
          </Small>
          <Small label="Guests">
            <Choice label="Guests" value={search.guests} options={GUESTS} onChange={(v) => setSearch((s) => ({ ...s, guests: v }))} className="city-input" />
          </Small>
          <Small label="Rooms">
            <Choice label="Rooms" value={search.rooms} options={ROOMS} onChange={(v) => setSearch((s) => ({ ...s, rooms: v }))} className="city-input" />
          </Small>
        </div>
        {/* The list or a place's rooms, scrolling inside the ticket */}
        <div
          onScroll={() => buildingWork.current?.pauseForScroll()}
          className="ticket-scroll -mx-2 mt-2 max-h-[30dvh] overflow-y-auto overscroll-contain px-2 [@media(min-aspect-ratio:5/4)]:max-h-[max(12rem,calc(100dvh-27rem))]"
        >
          {chosen ? (
            <Rooms stay={chosen} nights={nights} search={search} book={book} onBack={() => setPicked(null)} />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1.5 bg-cream-light pb-2 pl-1 pt-1">
                <div className="flex w-full items-center gap-2">
                  <input type="search" aria-label="Find a stay by name or street" placeholder="Hotel name or street" dir="auto" value={query} onChange={(e) => setQuery(e.target.value)}
                    className="min-w-0 flex-1 rounded-[0.5rem] border border-navy/30 bg-cream-light px-2.5 py-1.5 text-sm text-navy placeholder:text-navy/60" />
                  <button type="button" disabled={!ready || !stays.length} onClick={showMatches} className="text-xs font-bold text-magenta-deep underline underline-offset-4 disabled:opacity-45">Show on map</button>
                </div>
                {sent.city.code === "CAI" && (
                  <select aria-label="Cairo area" value={areaName} onChange={(e) => chooseArea(e.target.value)}
                    className="max-w-full rounded border border-navy/30 bg-cream-light px-1.5 py-1 text-xs font-semibold text-navy">
                    <option value="">All Cairo</option>
                    {CAIRO_AREAS.map((a) => <option key={a.name} value={a.name}>Within 1 km · {a.name}</option>)}
                  </select>
                )}
                {(["all", ...kinds] as Kind[]).map((k) => (
                  <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={chip(kind === k)}>
                    <span className="inline-block skew-x-[12deg]">{k === "all" ? "All" : KIND_LABEL[k]}</span>
                  </button>
                ))}
                <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-[0.72rem] font-semibold text-navy/75">
                  <input type="checkbox" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} className="accent-magenta" />
                  Free rooms only
                </label>
                <button type="button" aria-pressed={priceOrder} onClick={() => setPriceOrder((on) => !on)} className={chip(priceOrder)}>
                  <span className="inline-block skew-x-[12deg]">Lowest price</span>
                </button>
              </div>
              {data && !stays.length && <p role="status" className="px-2 py-3 text-sm text-navy/75">No matching stays. Try another name, street or filter.</p>}
              <ul>
                {stays.map((s) => (
                  <StayRow key={s.id} stay={s} highlighted={hover === s.id} pick={pick} onHover={previewStay} />
                ))}
              </ul>
            </>
          )}
        </div>
        <p className="mt-2 border-t-[1.5px] border-dashed border-navy/20 pt-1.5 text-[0.62rem] font-medium leading-snug text-navy/50">
          Places from OpenStreetMap.
        </p>
      </div>
    </>
  );

  return (
    <div
      role="region"
      aria-label={`Places to stay in ${sent.city.city}`}
      inert={!open}
      className="pointer-events-auto absolute inset-0 bg-cream"
    >
      {/* MapLibre makes its container position: relative, so it sits in a box of its own */}
      <div className="city-map absolute inset-0">
        <div ref={box} className="h-full w-full" />
      </div>
      {failed && (
        <p className="absolute inset-x-0 top-1/2 text-center font-display text-lg font-bold italic text-navy">The city map could not load. Check the connection and try again.</p>
      )}
      {/* Kept on the ticket on the way out until the clouds have closed */}
      {slot && createPortal(<div inert={!open}>{paper}</div>, slot)}

      {/* Zoom, tilt, satellite: where the world map's buttons are */}
      <div className={`absolute left-3 top-[9.6rem] flex flex-col gap-1 [@media(min-aspect-ratio:5/4)]:bottom-8 [@media(min-aspect-ratio:5/4)]:left-8 [@media(min-aspect-ratio:5/4)]:top-auto`}>
        <button type="button" aria-label="Zoom in" className={ctl} onClick={() => zoom(1)}>
          +
        </button>
        <button type="button" aria-label="Zoom out" className={ctl} onClick={() => zoom(-1)}>
          −
        </button>
        <button type="button" aria-label="Tilt or flatten the map" className={`${ctl} text-[0.7rem] italic`} onClick={tilt}>
          3D
        </button>
        <button
          type="button"
          aria-label="Photo view"
          aria-pressed={satellite}
          title="Photo view: the satellite picture, and the buildings in its colours"
          className={`${ctl} ${satellite ? "!bg-navy !text-cream" : ""}`}
          onClick={() => setSatellite((on) => !on)}
        >
          <svg aria-hidden viewBox="0 0 20 20" className="size-[1.05rem]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
            <path d="M10 2.5 17.5 6.5 10 10.5 2.5 6.5ZM2.5 10 10 14l7.5-4M2.5 13.5 10 17.5l7.5-4" />
          </svg>
        </button>
      </div>
      {/* How to move, where the world map's own line is */}
      <p
        aria-hidden
        className={`pointer-events-none absolute bottom-7 left-[calc((100%-min(29rem,40vw)-5vw)/2)] hidden -translate-x-1/2 items-center gap-3 whitespace-nowrap border-[1.5px] border-navy bg-cream-light px-4 py-1.5 font-display text-[0.68rem] font-bold uppercase italic tracking-[0.08em] text-navy [@media(min-aspect-ratio:5/4)]:flex`}
      >
        Drag to move <i className="size-1 rounded-full bg-magenta" /> Scroll to zoom <i className="size-1 rounded-full bg-magenta" /> Right-drag to turn <i className="size-1 rounded-full bg-magenta" /> Esc to go back
      </p>
    </div>
  );
}

const StayRow = memo(function StayRow({ stay, highlighted, pick, onHover }: {
  stay: Stay;
  highlighted: boolean;
  pick: (id: string) => void;
  onHover: (id: string | null) => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={() => pick(stay.id)}
        onPointerEnter={() => onHover(stay.id)}
        onPointerLeave={() => onHover(null)}
        className={`flex w-full items-center gap-3 rounded-[0.5rem] px-2 py-2 text-left transition-colors ${highlighted ? "bg-magenta/10" : "hover:bg-magenta/10"}`}
      >
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <b className="truncate font-display text-[0.95rem] font-bold leading-tight tracking-[-0.01em] text-navy">{stay.name}</b>
            <Stars stay={stay} />
          </span>
          <span className="block truncate text-[0.72rem] font-medium text-navy/60">
            {KIND_LABEL[stay.kind]}
            {stay.street ? ` · ${stay.street}` : ""}
          </span>
        </span>
        <span className="shrink-0 text-right">
          {stay.from === null ? (
            <span className="font-display text-xs font-bold italic text-navy/45">Full</span>
          ) : (
            <>
              <b className="block font-display text-[1.3rem] font-extrabold italic leading-none tracking-[-0.02em] text-magenta">{money(stay.from)}</b>
              <span className="text-[0.64rem] font-semibold text-navy/50">a night</span>
            </>
          )}
        </span>
      </button>
    </li>
  );
});

// A hotel's star rating: a pink star with the number on it
function Stars({ stay }: { stay: Stay }) {
  if (stay.kind !== "hotel" || !stay.stars) return null;
  return (
    <svg role="img" aria-label={`${stay.stars} star hotel`} viewBox="0 0 24 24" className="size-[1.7rem] shrink-0">
      <path d="M12.0 1.4L15.9 7.3L22.7 9.1L18.3 14.6L18.6 21.7L12.0 19.2L5.4 21.7L5.7 14.6L1.3 9.1L8.1 7.3Z" fill="#E2287E" stroke="#E2287E" strokeWidth="2.4" strokeLinejoin="round" />
      <text x="12" y="17" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#F8EEE1" style={{ fontFamily: "var(--font-display)", fontStyle: "normal" }}>
        {stay.stars}
      </text>
    </svg>
  );
}

function Small({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-0.5 rounded-[0.7rem] border-[1.5px] border-navy/30 px-2.5 py-1.5 focus-within:border-navy">
      <span className="font-display text-[0.55rem] font-bold uppercase tracking-[0.14em] text-navy/55">{label}</span>
      {children}
    </label>
  );
}

function Rooms({
  stay,
  nights,
  search,
  book,
  onBack,
}: {
  stay: Stay;
  nights: number;
  search: { guests: number; rooms: number };
  book: string;
  onBack: () => void;
}) {
  const per = stay.kind === "hostel";
  return (
    <div className="px-1 pb-1 pt-1">
      <button type="button" onClick={onBack} className="font-display text-[0.68rem] font-extrabold uppercase italic tracking-[0.12em] text-navy/60 hover:text-magenta">
        ← All stays
      </button>
      <h3 className="mt-1 flex items-center gap-2 font-display text-xl font-extrabold italic leading-tight tracking-[-0.03em] text-navy">
        <span className="min-w-0">{stay.name}</span>
        <Stars stay={stay} />
      </h3>
      <p className="mt-0.5 text-[0.75rem] font-medium text-navy/60">
        {KIND_LABEL[stay.kind]}
        {stay.street ? ` · ${stay.street}` : ""}
      </p>
      <ul className="mt-3 flex flex-col gap-2">
        {stay.rooms.map((r) => {
          const fits = roomFits(stay, r, search);
          return (
            <li key={r.id} className={`border-[1.5px] border-navy/20 bg-cream px-3 py-2.5 ${fits ? "" : "opacity-55"}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <b className="block font-display text-[0.92rem] font-bold leading-tight text-navy">{r.name}</b>
                  <span className="block text-[0.72rem] font-medium text-navy/60">
                    {r.bed} · sleeps {r.sleeps}
                  </span>
                </div>
                <div className="shrink-0 text-right">
                  <b className="block font-display text-[1.3rem] font-extrabold italic leading-none tracking-[-0.02em] text-magenta">{money(r.price)}</b>
                  <span className="text-[0.62rem] font-semibold text-navy/50">{per && r.sleeps === 1 ? "a bed, a night" : "a night"}</span>
                </div>
              </div>
              {r.perks.length > 0 && <p className="mt-1 text-[0.7rem] font-semibold text-sky-deep">{r.perks.join(" · ")}</p>}
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-[0.7rem] font-semibold text-navy/60">
                  {r.left === 0 ? "None left for these dates" : !fits ? "Too small for this search" : r.left <= 2 ? `Only ${r.left} left` : `${r.left} left`}
                </span>
                {fits && (
                  <Link
                    href={book}
                    className="-skew-x-[12deg] bg-magenta px-3 py-1 font-display text-[0.7rem] font-extrabold uppercase italic tracking-wide text-cream transition-colors hover:bg-magenta-deep"
                  >
                    <span className="inline-block skew-x-[12deg]">Reserve · {money(r.price * nights * (per && r.sleeps === 1 ? search.guests : search.rooms))}</span>
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ---- The pins ----

// A price tag with a point at the bottom, drawn once and stretched round each
// price (MapLibre's icon-text-fit)
function tag(fill: string, edge: string) {
  const r = 2; // device pixels per CSS pixel
  const w = 40;
  const h = 24;
  const point = 6;
  const c = document.createElement("canvas");
  c.width = w * r;
  c.height = (h + point) * r;
  const g = c.getContext("2d")!;
  g.scale(r, r);
  g.beginPath();
  const x0 = 1;
  const y0 = 1;
  const x1 = w - 1;
  const y1 = h - 1;
  const k = 5;
  g.moveTo(x0 + k, y0);
  g.lineTo(x1 - k, y0);
  g.quadraticCurveTo(x1, y0, x1, y0 + k);
  g.lineTo(x1, y1 - k);
  g.quadraticCurveTo(x1, y1, x1 - k, y1);
  g.lineTo(w / 2 + point, y1);
  g.lineTo(w / 2, y1 + point);
  g.lineTo(w / 2 - point, y1);
  g.lineTo(x0 + k, y1);
  g.quadraticCurveTo(x0, y1, x0, y1 - k);
  g.lineTo(x0, y0 + k);
  g.quadraticCurveTo(x0, y0, x0 + k, y0);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = 1.5;
  g.strokeStyle = edge;
  g.stroke();
  return {
    image: g.getImageData(0, 0, c.width, c.height),
    options: {
      pixelRatio: r,
      // Stretch either side of the point, never the point itself
      stretchX: [
        [7 * r, (w / 2 - point - 1) * r],
        [(w / 2 + point + 1) * r, (w - 7) * r],
      ] as [number, number][],
      stretchY: [[7 * r, (h - 7) * r]] as [number, number][],
      content: [6 * r, 3 * r, (w - 6) * r, (h - 3) * r] as [number, number, number, number],
    },
  };
}

function addPins(m: MapLibre) {
  for (const [name, fill, edge] of [
    ["tag", MAGENTA, NAVY],
    ["tag-full", LAVENDER, NAVY],
    ["tag-on", NAVY, NAVY],
  ] as const) {
    const t = tag(fill, edge);
    m.addImage(name, t.image, t.options);
  }
  m.addSource("stays", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  m.addSource("stays-highlight", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  // Every place gets a dot; a price tag shows where there is room for one
  m.addLayer({
    id: "stay-dots",
    type: "circle",
    source: "stays",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 2.5, 17, 5],
      "circle-color": ["case", ["get", "free"], MAGENTA, LAVENDER],
      "circle-stroke-color": CREAM,
      "circle-stroke-width": 1.5,
      "circle-pitch-alignment": "map",
    },
  });
  const tagLayout = {
    "icon-text-fit": "both" as const,
    "icon-text-fit-padding": [2, 6, 2, 6] as [number, number, number, number],
    "icon-anchor": "bottom" as const,
    "text-anchor": "bottom" as const,
    "text-offset": [0, -0.95] as [number, number],
    "text-field": ["get", "label"] as ["get", string],
    "text-font": FONT_BOLD,
    "text-size": 12.5,
    "icon-pitch-alignment": "viewport" as const,
    "text-pitch-alignment": "viewport" as const,
  };
  m.addLayer({
    id: "stay-pills",
    type: "symbol",
    source: "stays",
    minzoom: 12.5,
    layout: { ...tagLayout, "icon-image": ["case", ["get", "free"], "tag", "tag-full"], "symbol-sort-key": ["get", "rank"], "text-padding": 4 },
    paint: { "text-color": ["case", ["get", "free"], CREAM, NAVY] },
  });
  m.addLayer({
    id: "stay-on",
    type: "symbol",
    source: "stays-highlight",
    layout: { ...tagLayout, "icon-image": "tag-on", "icon-allow-overlap": true, "text-allow-overlap": true, "text-size": 14 },
    paint: { "text-color": CREAM },
  });
}
