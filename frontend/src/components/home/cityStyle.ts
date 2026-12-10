// The city view's map style (CityView.tsx): OpenStreetMap's streets, water
// and parks in the site's palette, with every building stood up in 3D at its
// real footprint and, where it is known, its real height.
//
// Streets and ground: OpenFreeMap (openfreemap.org, free, no key), in the
// OpenMapTiles schema. © OpenMapTiles, data © OpenStreetMap contributors.
//
// Buildings: Overture Maps (overturemaps.org, free, no key), which joins
// OpenStreetMap's buildings with the footprints Microsoft and Google traced
// from satellite pictures, so cities OpenStreetMap has barely drawn are
// filled in. If Overture cannot be reached, OpenFreeMap's own (sparser)
// buildings stand in.
//
// Drawn mode textures walls with procedural window facades (cityFacades.ts);
// Photo view paints each building from Esri World Imagery (cityPhoto.ts).
import type { StyleSpecification, ExpressionSpecification } from "maplibre-gl";
import { facadePattern } from "./cityFacades";

const TILES = "https://tiles.openfreemap.org/planet";
const GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
export const SATELLITE = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
// Overture keeps each release for about two months, so the newest one is
// looked up in its catalogue (CityView.tsx) and never written down here
export const OVERTURE_CATALOG = "https://stac.overturemaps.org/catalog.json";
// The release to try if the catalogue cannot be reached (it will age out; the catalogue is the real source)
export const OVERTURE_LAST_KNOWN = "2026-10-21.0";
export const overtureBuildings = (release: string) => `pmtiles://https://tiles.overturemaps.org/${release}/buildings.pmtiles`;
const OVERTURE_CREDIT =
  'Buildings © <a href="https://overturemaps.org" target="_blank">Overture Maps Foundation</a> (OpenStreetMap, Microsoft, Google Open Buildings); heights: Google Open Buildings 2.5D, GHSL (EU JRC)';
const SATELLITE_CREDIT = "Imagery © Esri, Maxar, Earthstar Geographics";
export const ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';

// The ground and what lies on it
const LAND = "#F3E6D3";
const BLOCK = "#EFDFCA";
const GREEN = "#CFE0B4";
const WOOD = "#C2D8A4";
const SAND = "#F1E1BF";
const WATER = "#A9CDEB";
const WATER_LINE = "#8DBBE2";
const AIRFIELD = "#E9E2EE";
// Streets: the big ones blush pink, the rest white, all edged in lavender
const ROAD = "#FFFFFF";
const ROAD_EDGE = "#D8D1E6";
const MAJOR = "#FBE0EA";
const MAJOR_EDGE = "#E7A8C3";
const RAIL = "#B3ACCB";
const PATH = "#DCCBB1";
// Words
const INK = "#3A4170";
const INK_SOFT = "#6B6E90";
const HALO = "#FFFDF8";
const SEA_INK = "#2F65A7";

export const FONT = ["Noto Sans Regular"];
export const FONT_BOLD = ["Noto Sans Bold"];
const FONT_ITALIC = ["Noto Sans Italic"];

const NAME: ExpressionSpecification = ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name"]];

// A street's width at zoom 12 and at zoom 18 (px), growing as the map does
const width = (at12: number, at18: number): ExpressionSpecification => ["interpolate", ["exponential", 1.6], ["zoom"], 12, at12, 18, at18];

const MAJOR_CLASSES = ["motorway", "trunk", "primary"];
const MID_CLASSES = ["secondary", "tertiary"];
const MINOR_CLASSES = ["minor", "service", "track", "raceway", "busway"];

type Layer = StyleSpecification["layers"][number];

// ---- Buildings ----

// Metres to a storey, for buildings that give storeys and no height
const STOREY = 3.2;
// A building with no height or storeys on record gets a guess from what kind
// of building it is (metres); OTHER is for those with no kind either, which
// is most of the footprints traced from satellite pictures
const GUESS: [string[], number][] = [
  [["shed", "garage", "garages", "carport", "hut", "kiosk", "roof", "greenhouse", "service", "toilets"], 3],
  [["house", "detached", "semidetached_house", "bungalow", "cabin", "farm", "static_caravan", "terrace"], 6.5],
  [["industrial", "warehouse", "retail", "supermarket", "school", "kindergarten", "hangar"], 8],
  [["apartments", "residential", "dormitory", "commercial", "hospital", "university", "college", "civic", "government", "public"], 14],
  [["office", "hotel"], 18],
];
const OTHER = 9;
// Buildings at least this tall (metres) cast the long shadow
const TALL = 30;
// The shadow's reach on the ground (metres), for low and tall buildings
const SHADOW = [7, 22];
const SHADE = "#232A4D";

// `height` may use what the city view measured (the feature state `h`,
// cityHeights.ts); `sure` is the height on record only, for filters, which
// cannot read a feature's state
// `hide` flattens a building away, per layer, on what the city view found
// wrong with it (cityDuplicates.ts)
type Shape = { source: string; layers: string[]; height: ExpressionSpecification; sure: ExpressionSpecification; base: ExpressionSpecification; keep: ExpressionSpecification[]; hide: ExpressionSpecification[] };

// Overture: a building, and the parts of the buildings drawn in parts (a
// tower on its podium), which stand in for their whole; the city view
// tidies what would draw walls on top of each other (cityDuplicates.ts)
const GONE: ExpressionSpecification = ["boolean", ["feature-state", "gone"], false];
// A building drawn in parts is drawn whole only when its parts do not add up
const IN_PARTS: ExpressionSpecification = ["all", ["==", ["get", "has_parts"], true], ["!", ["boolean", ["feature-state", "whole"], false]]];
const guess = ["match", ["coalesce", ["get", "class"], ""], ...GUESS.flatMap(([kinds, h]) => [kinds, h]), OTHER] as unknown as ExpressionSpecification;
export const OVERTURE_SOURCE = "buildings";
export const OVERTURE_LAYERS = ["building", "building_part"];
const OVERTURE: Shape = {
  source: OVERTURE_SOURCE,
  layers: OVERTURE_LAYERS,
  // On record; else storeys; else measured from the satellite height picture; else a guess
  height: ["case", ["has", "height"], ["get", "height"], ["has", "num_floors"], ["*", STOREY, ["get", "num_floors"]], ["coalesce", ["feature-state", "h"], guess]],
  sure: ["case", ["has", "height"], ["get", "height"], ["has", "num_floors"], ["*", STOREY, ["get", "num_floors"]], 0],
  // Its own, or, standing inside another building's footprint, that one's roof (`rest`)
  base: ["max", ["number", ["feature-state", "rest"], 0], ["case", ["has", "min_height"], ["get", "min_height"], ["has", "min_floor"], ["*", STOREY, ["get", "min_floor"]], 0]],
  keep: [
    ["!=", ["get", "is_underground"], true],
    ["!=", ["get", "is_underground"], true],
  ],
  hide: [["any", GONE, IN_PARTS], GONE],
};
// OpenFreeMap's own, when Overture cannot be reached
const PLAIN: Shape = {
  source: "osm",
  layers: ["building"],
  height: ["coalesce", ["get", "render_height"], OTHER],
  sure: ["coalesce", ["get", "render_height"], OTHER],
  base: ["coalesce", ["get", "render_min_height"], 0],
  keep: [["!", ["has", "hide_3d"]]],
  hide: [["literal", false]],
};

// A length on the ground (metres, at about 30° north or south) in pixels at each zoom
const metres = (m: number, sign: [number, number]): ExpressionSpecification => [
  "interpolate",
  ["exponential", 2],
  ["zoom"],
  14,
  ["literal", [(sign[0] * m) / 8.3, (sign[1] * m) / 8.3]],
  19,
  ["literal", [(sign[0] * m * 32) / 8.3, (sign[1] * m * 32) / 8.3]],
];

const drawnRoof = (shape: Shape): ExpressionSpecification => ["interpolate", ["linear"], shape.height, 3, "#d9cbb9", 25, "#ede3ce", 65, "#dadbd2", 150, "#c1c9c9"];

function buildings(shape: Shape): Layer[] {
  const out: Layer[] = [];
  // Shadows first, thrown down and to the left, away from the light
  shape.layers.forEach((layer, i) => {
    [false, true].forEach((tall) => {
      out.push({
        id: `shadow-${layer}-${tall ? "tall" : "low"}`,
        type: "fill",
        source: shape.source,
        "source-layer": layer,
        minzoom: 14,
        filter: ["all", shape.keep[i], tall ? [">=", shape.sure, TALL] : ["<", shape.sure, TALL]],
        paint: {
          "fill-color": SHADE,
          // No shadow under a hidden copy either
          "fill-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 15, ["case", shape.hide[i], 0, tall ? 0.16 : 0.13]],
          "fill-translate": metres(SHADOW[tall ? 1 : 0], [-1, 0.75]),
          "fill-translate-anchor": "viewport",
        },
      });
    });
  });
  shape.layers.forEach((layer, i) => {
    out.push({
      // The buildings rise out of the ground as the map comes in
      id: `buildings-${layer}`,
      type: "fill-extrusion",
      source: shape.source,
      "source-layer": layer,
      minzoom: 14,
      filter: shape.keep[i],
      paint: {
        "fill-extrusion-pattern": facadePattern,
        "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 14, 0, 15, ["case", shape.hide[i], 0, shape.height]],
        "fill-extrusion-base": ["interpolate", ["linear"], ["zoom"], 14, 0, 15, ["case", shape.hide[i], 0, shape.base]],
        "fill-extrusion-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 14.6, 1],
        "fill-extrusion-vertical-gradient": true,
      },
    });
    const roof: ExpressionSpecification = ["case", shape.hide[i], 0, ["+", shape.height, 0.4]];
    out.push({
      id: `buildings-roof-${layer}`,
      type: "fill-extrusion",
      source: shape.source,
      "source-layer": layer,
      minzoom: 14,
      filter: shape.keep[i],
      paint: {
        "fill-extrusion-color": drawnRoof(shape),
        "fill-extrusion-base": ["interpolate", ["linear"], ["zoom"], 14, 0, 15, ["case", shape.hide[i], 0, shape.height]],
        "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 14, 0, 15, roof],
        "fill-extrusion-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 14.6, 1],
      },
    });
  });
  return out;
}

// In the photo view a building takes the colour the satellite picture has
// where it stands (the feature states `roof` and `wall`, cityPhoto.ts); a
// plain stone until that has been read
const PHOTO_ROOF: ExpressionSpecification = ["to-color", ["feature-state", "roof"], "#B9B2A6"];
const PHOTO_WALL: ExpressionSpecification = ["to-color", ["feature-state", "wall"], "#CFC6B8"];
const DRAWN_LIGHT = { anchor: "viewport" as const, color: "#FFF8EF", intensity: 0.28, position: [1.4, 50, 50] as [number, number, number] };
// Whiter and from higher up, so the roofs keep the picture's colours
const PHOTO_LIGHT = { anchor: "viewport" as const, color: "#FFFFFF", intensity: 0.3, position: [1.3, 40, 35] as [number, number, number] };

type Paintable = {
  getStyle(): StyleSpecification;
  getSource(id: string): unknown;
  setPaintProperty(layer: string, name: string, value: unknown): unknown;
  setLayoutProperty(layer: string, name: string, value: unknown): unknown;
  setLight(light: typeof DRAWN_LIGHT): unknown;
};

/**
 * Switches the map between the drawn city (procedural facades) and the photo
 * view (the satellite picture on the ground, every building painted in the
 * picture's colours, and no drawn shadows).
 */
export function dressCity(m: Paintable, photo: boolean) {
  const shape = m.getSource(OVERTURE_SOURCE) ? OVERTURE : PLAIN;
  m.setLayoutProperty("satellite", "visibility", photo ? "visible" : "none");
  m.setLight(photo ? PHOTO_LIGHT : DRAWN_LIGHT);
  shape.layers.forEach((layer) => {
    m.setPaintProperty(`buildings-${layer}`, "fill-extrusion-pattern", photo ? undefined : facadePattern);
    m.setPaintProperty(`buildings-${layer}`, "fill-extrusion-color", photo ? PHOTO_WALL : undefined);
    m.setPaintProperty(`buildings-roof-${layer}`, "fill-extrusion-color", photo ? PHOTO_ROOF : drawnRoof(shape));
  });
  for (const l of m.getStyle().layers) if (l.id.startsWith("shadow-")) m.setLayoutProperty(l.id, "visibility", photo ? "none" : "visible");
  // The drawn streets and names stay, thinner, so the picture can still be read
  for (const l of m.getStyle().layers) if (l.type === "line" && l.id.startsWith("street-")) m.setPaintProperty(l.id, "line-opacity", photo ? 0.28 : 1);
}

function street(id: string, classes: string[], fill: string, edge: string, w: [number, number], minzoom = 11): Layer[] {
  const filter: ExpressionSpecification = ["all", ["match", ["get", "class"], classes, true, false], ["!=", ["get", "brunnel"], "tunnel"]];
  return [
    {
      id: `${id}-edge`,
      type: "line",
      source: "osm",
      "source-layer": "transportation",
      minzoom,
      filter,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": edge, "line-width": width(w[0] + 1, w[1] + 3) },
    },
    {
      id,
      type: "line",
      source: "osm",
      "source-layer": "transportation",
      minzoom,
      filter,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": fill, "line-width": width(w[0], w[1]) },
    },
  ];
}

/** `overture`: the building tiles' address (overtureBuildings), or null to use OpenFreeMap's own buildings */
export function cityStyle(overture: string | null): StyleSpecification {
  const minor = street("street-minor", MINOR_CLASSES, ROAD, ROAD_EDGE, [0.4, 9], 13);
  const mid = street("street-mid", MID_CLASSES, ROAD, ROAD_EDGE, [1.1, 16]);
  const major = street("street-major", MAJOR_CLASSES, MAJOR, MAJOR_EDGE, [1.8, 22]);
  const motorway = street("street-motorway", ["motorway"], MAJOR, MAJOR_EDGE, [2.2, 26], 9);
  return {
    version: 8,
    name: "Contrail city",
    glyphs: GLYPHS,
    sources: {
      osm: { type: "vector", url: TILES, attribution: ATTRIBUTION },
      ...(overture ? { [OVERTURE_SOURCE]: { type: "vector" as const, url: overture, promoteId: "id", attribution: OVERTURE_CREDIT } } : {}),
      satellite: { type: "raster", tiles: [SATELLITE], tileSize: 256, maxzoom: 18, attribution: SATELLITE_CREDIT },
    },
    // Lit from the upper right, warm, and fixed to the screen so a turn of the
    // map keeps the same faces in the light. Strong enough that the walls
    // facing away are clearly in shade
    light: DRAWN_LIGHT,
    sky: {
      "sky-color": "#A9C8E8",
      "horizon-color": "#F7DFD0",
      "fog-color": "#F6EADB",
      "sky-horizon-blend": 0.75,
      "horizon-fog-blend": 0.6,
      "fog-ground-blend": 0.55,
      "atmosphere-blend": 0,
    },
    layers: [
      { id: "land", type: "background", paint: { "background-color": LAND } },
      {
        id: "blocks",
        type: "fill",
        source: "osm",
        "source-layer": "landuse",
        filter: ["match", ["get", "class"], ["residential", "suburb", "neighbourhood", "commercial", "retail", "industrial"], true, false],
        paint: { "fill-color": BLOCK, "fill-opacity": 0.7 },
      },
      {
        id: "green",
        type: "fill",
        source: "osm",
        "source-layer": "landcover",
        filter: ["match", ["get", "class"], ["grass", "wood", "farmland", "wetland"], true, false],
        paint: { "fill-color": ["match", ["get", "class"], "wood", WOOD, GREEN], "fill-opacity": 0.85 },
      },
      {
        id: "sand",
        type: "fill",
        source: "osm",
        "source-layer": "landcover",
        filter: ["==", ["get", "class"], "sand"],
        paint: { "fill-color": SAND },
      },
      {
        id: "parks",
        type: "fill",
        source: "osm",
        "source-layer": "park",
        paint: { "fill-color": GREEN },
      },
      {
        id: "sport",
        type: "fill",
        source: "osm",
        "source-layer": "landuse",
        filter: ["match", ["get", "class"], ["pitch", "stadium", "cemetery", "playground"], true, false],
        paint: { "fill-color": GREEN, "fill-opacity": 0.75 },
      },
      {
        id: "airfield",
        type: "fill",
        source: "osm",
        "source-layer": "aeroway",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": AIRFIELD },
      },
      {
        id: "water",
        type: "fill",
        source: "osm",
        "source-layer": "water",
        paint: { "fill-color": WATER },
      },
      {
        id: "waterways",
        type: "line",
        source: "osm",
        "source-layer": "waterway",
        paint: { "line-color": WATER_LINE, "line-width": width(0.6, 6) },
      },
      {
        id: "paths",
        type: "line",
        source: "osm",
        "source-layer": "transportation",
        minzoom: 14.5,
        filter: ["match", ["get", "class"], ["path", "pedestrian"], true, false],
        paint: { "line-color": PATH, "line-width": width(0.5, 2.2), "line-dasharray": [2, 1.2] },
      },
      {
        id: "tunnels",
        type: "line",
        source: "osm",
        "source-layer": "transportation",
        minzoom: 13,
        filter: ["all", ["==", ["get", "brunnel"], "tunnel"], ["match", ["get", "class"], [...MAJOR_CLASSES, ...MID_CLASSES, ...MINOR_CLASSES], true, false]],
        paint: { "line-color": ROAD_EDGE, "line-width": width(0.6, 12), "line-opacity": 0.55, "line-dasharray": [1.5, 1] },
      },
      minor[0],
      mid[0],
      major[0],
      motorway[0],
      minor[1],
      mid[1],
      major[1],
      motorway[1],
      {
        id: "rail",
        type: "line",
        source: "osm",
        "source-layer": "transportation",
        minzoom: 12,
        filter: ["all", ["match", ["get", "class"], ["rail", "transit"], true, false], ["!=", ["get", "brunnel"], "tunnel"]],
        paint: { "line-color": RAIL, "line-width": width(0.8, 3.5), "line-dasharray": [3, 2] },
      },
      {
        // The satellite picture, over the drawn ground and under the buildings (off until asked for)
        id: "satellite",
        type: "raster",
        source: "satellite",
        layout: { visibility: "none" },
        paint: { "raster-fade-duration": 200 },
      },
      ...buildings(overture ? OVERTURE : PLAIN),
      {
        id: "water-names",
        type: "symbol",
        source: "osm",
        "source-layer": "water_name",
        layout: { "text-field": NAME, "text-font": FONT_ITALIC, "text-size": 13, "text-letter-spacing": 0.06, "text-max-width": 8 },
        paint: { "text-color": SEA_INK, "text-halo-color": "rgba(255,255,255,0.7)", "text-halo-width": 1.2 },
      },
      {
        id: "street-names",
        type: "symbol",
        source: "osm",
        "source-layer": "transportation_name",
        minzoom: 14,
        filter: ["match", ["get", "class"], [...MAJOR_CLASSES, ...MID_CLASSES, "minor"], true, false],
        layout: {
          "symbol-placement": "line",
          "text-field": NAME,
          "text-font": FONT,
          "text-size": ["interpolate", ["linear"], ["zoom"], 14, 10, 18, 13],
          "text-max-angle": 30,
          "text-padding": 6,
        },
        paint: { "text-color": INK_SOFT, "text-halo-color": HALO, "text-halo-width": 1.6 },
      },
      {
        id: "sights",
        type: "symbol",
        source: "osm",
        "source-layer": "poi",
        minzoom: 15,
        filter: ["match", ["get", "class"], ["attraction", "museum", "monument", "castle", "park", "theatre", "place_of_worship"], true, false],
        layout: { "text-field": NAME, "text-font": FONT_ITALIC, "text-size": 11, "text-max-width": 8, "text-padding": 8 },
        paint: { "text-color": "#7A6F95", "text-halo-color": HALO, "text-halo-width": 1.4 },
      },
      {
        id: "districts",
        type: "symbol",
        source: "osm",
        "source-layer": "place",
        minzoom: 11,
        maxzoom: 16.5,
        filter: ["match", ["get", "class"], ["suburb", "quarter", "neighbourhood"], true, false],
        layout: {
          "text-field": NAME,
          "text-font": FONT_BOLD,
          "text-size": ["interpolate", ["linear"], ["zoom"], 11, 10, 15, 12],
          "text-transform": "uppercase",
          "text-letter-spacing": 0.14,
          "text-max-width": 7,
          "text-padding": 10,
        },
        paint: { "text-color": INK, "text-opacity": 0.55, "text-halo-color": HALO, "text-halo-width": 1.5 },
      },
    ],
  };
}
