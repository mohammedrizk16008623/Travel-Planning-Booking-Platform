// Seeing into the airliner: its cabin (public/models/contrail-cabin.glb, built by
// tools/airliner/build_contrail_cabin.py) and the painted inside of its shell.
// "side" is the hero's: the skin gives way in a wobbling blob that trails the
// pointer, wherever on the plane that is. "top" takes the roof off through a
// clean rounded hole with a painted lip, for choosing a cabin, and can light one
// class up.
//
// The cabin loads on its own, after the plane, so the hero never waits for it.
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import {
  cameraPosition,
  clamp,
  color,
  dot,
  exp,
  float,
  fract,
  fwidth,
  mix,
  mx_noise_float,
  normalLocal,
  positionGeometry,
  positionLocal,
  positionWorld,
  screenCoordinate,
  select,
  smoothstep,
  uniform,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import * as THREE from "three/webgpu";
import { belly, BODY_RADIUS, CABIN_MODEL, CABIN_ZONES, CX, fc, fr, type CabinId } from "./cabinShape";

export type CutMode = "side" | "top";

/** What the view from above wants shown; read every frame */
export type TopView = {
  /** 0 the roof on, 1 off */
  open: number;
  /** The class under the pointer, if any */
  hover: CabinId | null;
  chosen: CabinId;
  /** A class whose seats are left out (something else stands in for them); none by default */
  lifted?: CabinId | null;
  /** 0 the usual hole, 1 the whole roof off across its width, along the hole's length */
  wide?: number;
  /** The cabin's spans (CABIN_SPANS) folded along the plane: each one's new
   * middle (model x), its furniture's scale about its own middle on the
   * floor, and an extra scale upwards; optionally how much of its furniture
   * is left (1 all of it, 0 dissolved away, the floor and walls staying). None by default: as built */
  fold?: { at: ArrayLike<number>; scale: ArrayLike<number>; tall: ArrayLike<number>; size?: ArrayLike<number> } | null;
  /** 0 the chosen class's outline up over the seats, 1 its side nearer the
   * camera down on the floor just outside the window seats (for a low view
   * across the seats, so it does not cross them); 0 by default */
  low?: number;
};

/** The cabin, end to end, in spans that can each be squeezed or stretched
 * along the plane (model x, metres): the four classes and the lounge between
 * business and premium economy. Furniture outside them never moves */
const SPANS_BUILT: { id: CabinId | null; from: number; to: number }[] = [
  { id: "first", from: 4.8, to: 8.8 },
  { id: "business", from: 8.8, to: 12.95 },
  { id: null, from: 12.95, to: 15.65 },
  { id: "premium_economy", from: 15.65, to: 19.2 },
  { id: "economy", from: 19.2, to: 25.2 },
];
export const CABIN_SPANS = SPANS_BUILT.map((span) => ({ ...span, from: span.from - CX, to: span.to - CX }));
/** The cabin floor's top (model y), what folded furniture stands on */
const CABIN_FLOOR = -0.75;
// How far out the chosen class's outline runs on the floor beside the window seats (TopView.low)
const PICK_LOW_EDGE = 1.88;

let cabinFile: Promise<GLTF> | null = null;
export const loadCabin = () => (cabinFile ??= new GLTFLoader().loadAsync(CABIN_MODEL));

const PALETTE: Record<string, string> = {
  wall: "#F2DDBC",
  ceil: "#FBF0DC",
  dado: "#E2C9A6",
  bin: "#F7E8CF",
  floor: "#5B4C80",
  aisle: "#7A6A9E",
  navy: "#2D3A73",
  peri: "#5C6CAE",
  cream: "#F6EAD6",
  magenta: "#E2287E",
  wood: "#C98F55",
  woodtop: "#E0AE72",
  glass: "#9CCBEF",
  glow: "#FFE7A8",
  dark: "#242A4A",
  leaf: "#4E9A6B",
  pot: "#D9774E",
  slab: "#E8D2B0",
};
const SHADE_TINT = "#8E87C0";
const INK = "#2B3150";
const LIP = "#F8EEE1";
const LIP_INNER = "#CDBBD0";
// Never shaded: they are lights, or the sky
const UNSHADED = new Set(["glow", "glass"]);
// Outline round the furniture (metres): the hero draws the plane smaller
const CABIN_INK = { side: 0.042, top: 0.024 };
// The inside of the shell, wherever the skin is gone: warm paint with its frames
const SHELL_LIT = "#F1DFC6";
const SHELL_SHADE = "#CDBBC9";
const SHELL_FRAME = "#B9A6BE";
const FRAME_EVERY = 1.25;

// The blob: how many points trail the pointer, its reach round each (px), how
// quickly the first follows the pointer and the rest each other (per second),
// how long after the pointer last moved it starts to close (seconds), and how
// fast it opens and closes (per second)
const BLOB_POINTS = 4;
const BLOB_REACH = 108;
const BLOB_FOLLOW = [14, 7];
const BLOB_HOLD = 3;
const BLOB_OPEN = [7, 1.8];
// The points' strengths added up (at full open), and below what share of that
// nothing can be cut
const BLOB_STRENGTH = Array.from({ length: BLOB_POINTS }, (_, i) => 1 - 0.18 * i).reduce((a, b) => a + b, 0);
const BLOB_SHUT = 0.2;
// Where the hero's blob may open the skin: only along the passenger cabin
// (model x, metres: the plane's first window to its last), all the way round
// it; never the nose or the tail. `soft` is how far the blob fades out past
// each end, where its inked rim then runs
const SIDE_CUT = { from: -9.9, to: 7.2, soft: 0.3 };

// The cabin model and the airliner were built with different windows: the
// cabin's 20 at 1 m apart, the plane's passenger windows 0.75 m apart with
// wider gaps at the exits, and higher. Seen from the side the cabin is fitted
// to the plane: stretched along its length piece by piece so each of its
// windows (and the seats beside it) lands on one of the plane's, and lifted
// so the two window rows are one. Model space, metres; measured from
// public/models (the airliner's passenger glass and the cabin's shell_windows)
const CABIN_WINDOWS = Array.from({ length: 20 }, (_, i) => -9.15 + i);
const PLANE_WINDOWS = [-9.4, -8.1, -7.35, -6.6, -5.85, -5.1, -4.35, -3.6, -2.85, -2.1, -0.9, 0.15, 0.9, 1.65, 2.4, 3.15, 3.9, 4.65, 6.4, 7.15];
const WINDOW_LIFT = 0.668 - 0.495;
// Beyond the end windows it keeps the plane's own spacing
const WINDOW_PITCH = 0.75;
/** Where a point of the cabin at model x goes along the plane, and how much
 * that stretch is there */
function fitAlong(x: number): [number, number] {
  const last = CABIN_WINDOWS.length - 1;
  if (x <= CABIN_WINDOWS[0]) return [PLANE_WINDOWS[0] + (x - CABIN_WINDOWS[0]) * WINDOW_PITCH, WINDOW_PITCH];
  if (x >= CABIN_WINDOWS[last]) return [PLANE_WINDOWS[last] + (x - CABIN_WINDOWS[last]) * WINDOW_PITCH, WINDOW_PITCH];
  const i = Math.min(Math.floor(x - CABIN_WINDOWS[0]), last - 1);
  const f = (x - CABIN_WINDOWS[i]) / (CABIN_WINDOWS[i + 1] - CABIN_WINDOWS[i]);
  const stretch = (PLANE_WINDOWS[i + 1] - PLANE_WINDOWS[i]) / (CABIN_WINDOWS[i + 1] - CABIN_WINDOWS[i]);
  return [PLANE_WINDOWS[i] + f * (PLANE_WINDOWS[i + 1] - PLANE_WINDOWS[i]), stretch];
}
/** From the side, the floor's cut edge carried down to the plane's bottom:
 * an upright face along the middle (FLOOR_EDGE), from the floor's top
 * (model y) to just inside the belly, fairing included, over model x from-to */
function floorFace(top: number, from: number, to: number) {
  const steps = 64;
  const position: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = from + ((to - from) * i) / steps;
    const b = x + CX;
    const bottom = Math.min(fc(b) - fr(b) - belly(b, Math.PI) + 0.06, top - 0.02);
    position.push(x, top - 0.005, FLOOR_EDGE + 0.002, x, bottom, FLOOR_EDGE + 0.002);
    if (i < steps) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(Array.from({ length: position.length / 3 }, () => [0, 0, -1]).flat(), 3));
  g.setIndex(index);
  return g;
}
/** Fit a piece of the cabin to the plane (fitAlong, WINDOW_LIFT), in place */
function fitToPlane(g: THREE.BufferGeometry) {
  const position = g.getAttribute("position");
  const normal = g.getAttribute("normal");
  for (let i = 0; i < position.count; i++) {
    const [x, stretch] = fitAlong(position.getX(i));
    const y = position.getY(i) + WINDOW_LIFT;
    const z = position.getZ(i);
    const out = Math.hypot(y, z);
    const k = out > WALL_MOST ? WALL_MOST / out : 1;
    position.setXYZ(i, x, y * k, z * k);
    if (normal) {
      // Stretched along x, a surface leans less along x
      const nx = normal.getX(i) / stretch;
      const ny = normal.getY(i);
      const nz = normal.getZ(i);
      const l = Math.hypot(nx, ny, nz) || 1;
      normal.setXYZ(i, nx / l, ny / l, nz / l);
    }
  }
}
// Lifted, the cabin's walls are pulled in to this far from the fuselage's axis
// (metres), so they never show through the plane's skin (2.1 out)
const WALL_MOST = 2.0;

// The roof's hole: how far it reaches each way (metres, model space) and how
// round its corners are
const TOP = { x: 0.35, hx: 10.05, hz: 1.72, round: 1.25 };
// With the roof off across its width (`wide`), past the fuselage's sides
const TOP_WIDE_HZ = BODY_RADIUS + 0.25;
// Skin further out than this from the axis is never cut: wings, engines
const BODY_LIMIT = (BODY_RADIUS + 0.6) ** 2;
const SIDE_LIMIT = BODY_RADIUS + 0.2;
// Under the belly the wing-box fairing bulges out by up to this much (metres);
// the hero's blob opens it too, so the whole belly can be looked through
const FAIRING_MOST = 0.65;
// How far in from the fuselage's radius its skin counts as skin (metres), and
// the model x ahead of which the nose narrows below that
const SKIN_DEPTH = 0.25;
const NOSE_NARROWS = -7.4;
// Near this side of the middle the cabin's own walls are left out, so they
// don't stand between you and the seats
const NEAR_WALL = -0.15;
const ROOF_LINE = 0.12;
// From the side only the floor's far half is drawn, from the cabin's middle
// back, ending on a clean inked edge: the near seats stand clear of it
const FLOOR_EDGE = 0;
// The cabin sits square in the plane, as built
// How the lit cabin's own walls shade (the seats keep their full two tones)
const WALL_SHADE = 0.1;
const SEAT_SHADE = 0.36;

// ------------------------------------------------------------- the hole's lip
const ARC = 10;
const EDGE = 8;
const OUTLINE = 4 * (ARC + 1 + EDGE);
const CORNERS: [number, number, number][] = [
  [1, 1, 0],
  [-1, 1, Math.PI / 2],
  [-1, -1, Math.PI],
  [1, -1, (3 * Math.PI) / 2],
];

function outline(hx: number, hy: number, round: number, out: Float32Array) {
  const r = Math.min(round, hx, hy);
  let n = 0;
  const put = (x: number, y: number) => {
    out[n++] = x;
    out[n++] = y;
  };
  CORNERS.forEach(([sx, sy, a], i) => {
    const cx = sx * (hx - r);
    const cy = sy * (hy - r);
    for (let s = 0; s <= ARC; s++) {
      const t = a + (s / ARC) * (Math.PI / 2);
      put(cx + r * Math.cos(t), cy + r * Math.sin(t));
    }
    const ex = cx + r * Math.cos(a + Math.PI / 2);
    const ey = cy + r * Math.sin(a + Math.PI / 2);
    const [nx, ny, na] = CORNERS[(i + 1) % 4];
    const fx = nx * (hx - r) + r * Math.cos(na);
    const fy = ny * (hy - r) + r * Math.sin(na);
    for (let e = 1; e <= EDGE; e++) {
      const t = e / (EDGE + 1);
      put(ex + (fx - ex) * t, ey + (fy - ey) * t);
    }
  });
}

// A point on the skin, moved `off` metres out along the surface's normal
function onSkin(mode: CutMode, x: number, v: number, off: number, out: Float32Array, at: number) {
  const b = x + CX;
  const c = fc(b);
  let r = fr(b);
  let co: number;
  let si: number;
  if (mode === "side") {
    co = 0;
    for (let i = 0; i < 3; i++) {
      co = THREE.MathUtils.clamp((v - c) / r, -1, 1);
      r = fr(b) + belly(b, Math.acos(co));
    }
    si = Math.sqrt(1 - co * co);
  } else {
    si = THREE.MathUtils.clamp(-v / r, -1, 1);
    co = Math.sqrt(1 - si * si);
  }
  out[at] = x;
  out[at + 1] = c + (r + off) * co;
  out[at + 2] = -(r + off) * si;
}

function makeLip(mode: CutMode) {
  // Thickness in metres: thinner from above, where the plane is drawn larger
  const k = mode === "side" ? 1 : 0.55;
  const above = 0.014;
  const levels = [
    { d: 0.27 * k, off: above },
    { d: 0.16 * k, off: above },
    { d: 0, off: above },
    { d: 0, off: -0.27 },
    { d: -0.05 * k, off: -0.3 },
  ];
  const bands: [number, number, string][] = [
    [0, 1, INK],
    [1, 2, LIP],
    [2, 3, LIP_INNER],
    [3, 4, INK],
  ];
  const position = new THREE.BufferAttribute(new Float32Array(bands.length * 2 * OUTLINE * 3), 3);
  position.setUsage(THREE.DynamicDrawUsage);
  const colours = new Float32Array(bands.length * 2 * OUTLINE * 3);
  const index: number[] = [];
  bands.forEach(([, , hex], b) => {
    const tone = new THREE.Color(hex);
    const base = b * 2 * OUTLINE;
    for (let i = 0; i < 2 * OUTLINE; i++) tone.toArray(colours, (base + i) * 3);
    for (let i = 0; i < OUTLINE; i++) {
      const j = (i + 1) % OUTLINE;
      const [a0, a1, b0, b1] = [base + i, base + j, base + OUTLINE + i, base + OUTLINE + j];
      index.push(a0, b0, a1, a1, b0, b1);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", position);
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  geometry.setIndex(index);
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, vertexColors: true });
  material.name = "cut-lip";
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.name = "cut-lip";

  const flat = levels.map(() => new Float32Array(OUTLINE * 2));
  const rings = levels.map(() => new Float32Array(OUTLINE * 3));
  const set = (cu: number, cv: number, hu: number, hv: number, round: number) => {
    levels.forEach(({ d, off }, l) => {
      outline(Math.max(hu + d, 0.02), Math.max(hv + d, 0.02), Math.max(round + d, 0.01), flat[l]);
      for (let i = 0; i < OUTLINE; i++) onSkin(mode, cu + flat[l][i * 2], cv + flat[l][i * 2 + 1], off, rings[l], i * 3);
    });
    const out = position.array as Float32Array;
    bands.forEach(([from, to], b) => {
      out.set(rings[from], b * 2 * OUTLINE * 3);
      out.set(rings[to], (b * 2 + 1) * OUTLINE * 3);
    });
    position.needsUpdate = true;
  };
  return { mesh, set, geometry, material };
}

// ---------------------------------------------------------------- the cabin
type Group = "lining" | "shell" | "partition" | "top" | "floor" | "furniture";

function groupOf(mesh: THREE.Object3D, root: THREE.Object3D): Group {
  for (let o: THREE.Object3D | null = mesh; o && o !== root; o = o.parent) {
    if (o.name.startsWith("shell_lining")) return "lining";
    if (o.name.startsWith("shell_partitions")) return "partition";
    if (o.name.startsWith("shell_")) return "shell";
    if (o.name.startsWith("top_")) return "top";
    if (o.name === "floor" || o.name.startsWith("floor_")) return "floor";
  }
  return "furniture";
}

export function makeCutaway(mode: CutMode) {
  const toModel = uniform(new THREE.Matrix4());
  const centre = uniform(new THREE.Vector2());
  const half = uniform(new THREE.Vector2());
  const round = uniform(0.5);
  // Everything is worked out in the plane's own metres, whichever part it is on
  const q = toModel.mul(vec4(positionWorld, 1)).xyz;

  // The blob, a field round the points trailing the pointer, its edge wobbling
  // like liquid
  const spots = Array.from({ length: BLOB_POINTS }, () => uniform(new THREE.Vector3(0, 0, 0)));
  const ratio = uniform(1);
  const tick = uniform(0);
  const pixel = screenCoordinate.xy.div(ratio);
  const field = spots.reduce<THREE.Node<"float">>((sum, spot) => {
    const d = pixel.sub(vec2(spot.x, spot.y));
    return sum.add(spot.z.mul(exp(d.dot(d).div(-BLOB_REACH * BLOB_REACH))));
  }, float(0));
  const wobble = mx_noise_float(vec3(pixel.mul(0.012), tick.mul(0.9))).mul(0.16);
  // Kept to the cabin's length (SIDE_CUT)
  const along = smoothstep(SIDE_CUT.from, SIDE_CUT.from + SIDE_CUT.soft, q.x).mul(float(1).sub(smoothstep(SIDE_CUT.to - SIDE_CUT.soft, SIDE_CUT.to, q.x)));
  const blob = field.add(wobble.mul(smoothstep(0.05, 0.4, field))).mul(along);

  // The roof's hole
  const a = q.xz.sub(centre).abs().sub(half).add(round);
  const hole = a.max(0).length().add(a.x.max(a.y).min(0)).sub(round);
  const onBody = q.y.mul(q.y).add(q.z.mul(q.z)).lessThan(BODY_LIMIT);

  // The hero's blob opens the fuselage only: wings and engines stay solid in front
  const out = q.y.mul(q.y).add(q.z.mul(q.z)).sqrt();
  const under = q.y.negate().div(out.max(0.001));
  const reach = float(SIDE_LIMIT).add(smoothstep(0.3, 0.8, under).mul(FAIRING_MOST));
  const fuselage = select(out.lessThan(reach), float(1), float(0));

  /** 1 on the skin that is cut away */
  const seen = mode === "side" ? smoothstep(0.4, 0.46, blob).mul(fuselage) : select(hole.lessThan(0).and(q.y.greaterThan(0)).and(onBody), float(1), float(0));
  /** 1 on the ink line drawn on the skin round the blob */
  const rim = mode === "side" ? smoothstep(0.355, 0.375, blob).mul(fuselage) : null;

  const lip = mode === "top" ? makeLip(mode) : null;
  const group = new THREE.Group();
  group.name = "cutaway";
  group.visible = false;
  if (lip) {
    lip.mesh.visible = false;
    group.add(lip.mesh);
  }

  // Lighting up one class, from above
  const zone = uniform(new THREE.Vector2(-100, 100));
  const dim = uniform(0);
  const inZone = smoothstep(zone.x.sub(0.05), zone.x.add(0.05), q.x).mul(float(1).sub(smoothstep(zone.y.sub(0.05), zone.y.add(0.05), q.x)));
  const picked = uniform(new THREE.Vector2(0, 1));
  // A class left out (model x from-to, where it was built); empty by default
  const gone = uniform(new THREE.Vector2(1e3, -1e3));
  const stays = positionGeometry.x.lessThan(gone.x).or(positionGeometry.x.greaterThan(gone.y));
  // The spans folded along the plane (TopView.fold); as built by default
  const spanAt = CABIN_SPANS.map((span) => uniform((span.from + span.to) / 2));
  const spanScale = CABIN_SPANS.map(() => uniform(1));
  const spanTall = CABIN_SPANS.map(() => uniform(1));
  const spanSize = CABIN_SPANS.map(() => uniform(1));
  type V3 = typeof positionLocal;
  type F1 = ReturnType<typeof float>;
  /** A point of the cabin as built, where its span has moved it: furniture
   * shrinks or grows about its span's middle on the floor (`whole`), walls
   * across the cabin only slide along it */
  const fold = (p: V3, whole: boolean): V3 => {
    let out: V3 = p;
    CABIN_SPANS.forEach((span, i) => {
      const inside = p.x.greaterThanEqual(span.from).and(p.x.lessThan(span.to));
      const k = spanScale[i];
      const x = spanAt[i].add(p.x.sub((span.from + span.to) / 2).mul(k));
      const moved = whole ? vec3(x, p.y.sub(CABIN_FLOOR).mul(spanTall[i]).add(CABIN_FLOOR), p.z.mul(k)) : vec3(x, p.y, p.z);
      out = select(inside, moved, out) as unknown as V3;
    });
    return out;
  };
  /** How much a point's furniture is scaled, for its outline */
  const foldScale = (p: V3): F1 => {
    let k = float(1) as unknown as F1;
    CABIN_SPANS.forEach((span, i) => {
      k = select(p.x.greaterThanEqual(span.from).and(p.x.lessThan(span.to)), spanScale[i], k) as unknown as F1;
    });
    return k;
  };
  // How much of a span's furniture is left (TopView.fold.size), as a dissolve:
  // a fixed scatter of the screen's pixels, the ones above what is left cut
  // away (so the cabin stays opaque and sorts as before)
  let left = float(1) as unknown as F1;
  CABIN_SPANS.forEach((span, i) => {
    left = select(positionGeometry.x.greaterThanEqual(span.from).and(positionGeometry.x.lessThan(span.to)), spanSize[i], left) as unknown as F1;
  });
  const scatter = fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189));
  const kept = stays.and(scatter.lessThan(left));
  const pickedOn = uniform(0);
  const pickLow = uniform(0);

  // In the cabin's own axes, so it stays lit from the viewer's side as it turns
  const light = uniform(new THREE.Vector3(-0.25, 0.75, -0.6).normalize());
  const mats: THREE.Material[] = [];
  const geoms: THREE.BufferGeometry[] = [];
  if (lip) {
    geoms.push(lip.geometry);
    mats.push(lip.material);
  }

  const toon = (name: string, keep: ReturnType<typeof q.y.lessThan> | null, shadeBy = SEAT_SHADE) => {
    const base = new THREE.Color(PALETTE[name] ?? PALETTE.wall);
    const m = new THREE.MeshBasicNodeMaterial();
    m.name = `cabin-${name}`;
    let tone;
    if (name === "glass") tone = mix(color("#D8F0FB"), color("#7FB4E6"), smoothstep(0.1, 0.9, positionLocal.y));
    else if (UNSHADED.has(name)) tone = uniform(base);
    else {
      const shade = base.clone().lerp(new THREE.Color(SHADE_TINT), shadeBy);
      const lit = smoothstep(-0.12, -0.02, dot(normalLocal, light));
      tone = mix(uniform(shade), uniform(base), lit).mul(float(1).add(mx_noise_float(positionLocal.mul(2.4)).mul(0.05)));
    }
    if (mode === "top") {
      const quiet = mix(tone, color("#B9B4D6"), 0.62);
      tone = mix(tone, quiet, dim.mul(float(1).sub(inZone)));
    }
    m.colorNode = tone;
    if (keep) {
      m.opacityNode = select(keep, float(1), float(0));
      m.alphaTest = 0.5;
    }
    mats.push(m);
    return m;
  };

  const inside = new THREE.Group();
  inside.name = "cabin";
  group.add(inside);
  // The cabin proper
  const room = new THREE.Group();
  room.name = "cabin-room";
  inside.add(room);
  let ready = false;

  // The plane's shell seen from within, so that wherever the skin is gone (the
  // nose, the tail, the wings, the engines) there is a painted inside to see
  // and not the sky. The geometry stays the plane's
  let shellInside: THREE.MeshBasicNodeMaterial | null = null;
  // The floor's top (model y), once the cabin has loaded
  const floorLevel = uniform(-0.58);
  const addShell = (geometry: THREE.BufferGeometry) => {
    if (mode !== "side") return;
    if (!shellInside) {
      shellInside = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
      shellInside.name = "cabin-shell";
      const wall = mix(color(SHELL_SHADE), color(SHELL_LIT), smoothstep(-1.6, 1.2, q.y));
      const frame = float(1).sub(smoothstep(0.03, 0.06, q.x.div(FRAME_EVERY).fract().sub(0.5).abs()));
      // Under the floor the plane reads as solid floor down to its bottom, from
      // any angle the hero looks up at it, with an inked line at floor level
      const hold = mix(color(PALETTE.floor).mul(0.72), color(PALETTE.floor), smoothstep(-2.4, floorLevel, q.y));
      const solid = float(1).sub(smoothstep(floorLevel.sub(0.01), floorLevel.add(0.01), q.y));
      const line = float(1).sub(smoothstep(0.025, 0.04, floorLevel.sub(q.y).abs()));
      shellInside.colorNode = mix(mix(mix(wall, color(SHELL_FRAME), frame), hold, solid), color(INK), line);
      // Only the fuselage's own skin (and the belly fairing) has an inside: the
      // wing box running through it, the wings and the engines show none, so
      // they never stand dark between you and the cabin. Ahead of the wing the
      // nose narrows, so there all of it is kept
      const skin = out.greaterThan(BODY_RADIUS - SKIN_DEPTH).and(out.lessThan(reach)).or(q.x.lessThan(NOSE_NARROWS));
      shellInside.opacityNode = select(skin, float(1), float(0));
      shellInside.alphaTest = 0.5;
      mats.push(shellInside);
    }
    const mesh = new THREE.Mesh(geometry, shellInside);
    mesh.name = "cabin-shell";
    inside.add(mesh);
  };

  const attach = (file: GLTF) => {
    if (ready) return;
    ready = true;
    const root = file.scene;
    root.updateMatrixWorld(true);
    const bins = new Map<string, { group: Group; name: string; parts: THREE.BufferGeometry[] }>();
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const kind = groupOf(mesh, root);
      // Each view leaves out a different surface. Skip its geometry before copying it.
      if ((mode === "side" && kind === "top") || (mode === "top" && kind === "shell")) return;
      const name = (mesh.material as THREE.Material).name;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", mesh.geometry.getAttribute("position").clone());
      g.setAttribute("normal", mesh.geometry.getAttribute("normal").clone());
      if (mesh.geometry.index) g.setIndex(mesh.geometry.index.clone());
      g.applyMatrix4(mesh.matrixWorld);
      if (mode === "side") fitToPlane(g);
      const key = `${kind}:${name}`;
      if (!bins.has(key)) bins.set(key, { group: kind, name, parts: [] });
      bins.get(key)!.parts.push(g);
    });
    // From the side the cabin is cut lengthwise along the aisle: the near half
    // goes, seats and all, so nothing stands between you and the far row
    const nearKept = positionLocal.z.greaterThan(NEAR_WALL);
    const floorKept = positionLocal.z.greaterThan(FLOOR_EDGE);
    const underRoof = q.y.lessThan(ROOF_LINE);
    const inked: THREE.BufferGeometry[] = [];
    const walled: THREE.BufferGeometry[] = [];
    let floorTop = -Infinity;
    let floorFrom = Infinity;
    let floorTo = -Infinity;
    for (const { group: kind, name, parts } of bins.values()) {
      const merged = mergeGeometries(parts, false);
      parts.forEach((g) => g.dispose());
      if (!merged) continue;
      geoms.push(merged);
      if (kind === "floor") {
        merged.computeBoundingBox();
        const box = merged.boundingBox!;
        floorTop = Math.max(floorTop, box.max.y);
        floorFrom = Math.min(floorFrom, box.min.x);
        floorTo = Math.max(floorTo, box.max.x);
      }
      let keep = null;
      if (mode === "side") keep = kind === "floor" ? floorKept : nearKept;
      if (mode === "top" && kind === "lining") keep = underRoof;
      if (mode === "top" && kind === "furniture") keep = kept;
      const walls = mode === "side" && (kind === "lining" || kind === "shell");
      const paint = toon(name, keep, walls ? WALL_SHADE : SEAT_SHADE);
      if (mode === "top" && kind === "furniture") paint.positionNode = fold(positionLocal, true);
      // The floor, its aisle and the lounge's boards slide with their spans
      if (mode === "top" && (kind === "partition" || kind === "floor")) paint.positionNode = fold(positionLocal, false);
      // Both faces, so it reads as a floor from below too
      if (mode === "side" && kind === "floor") paint.side = THREE.DoubleSide;
      if (mode === "side" && kind === "floor") paint.colorNode = mix(color(INK), paint.colorNode as ReturnType<typeof color>, smoothstep(FLOOR_EDGE + 0.03, FLOOR_EDGE + 0.05, positionLocal.z));
      const mesh = new THREE.Mesh(merged, paint);
      mesh.name = `${kind}-${name}`;
      mesh.frustumCulled = false;
      room.add(mesh);
      if (kind === "furniture") inked.push(merged);
      else if (mode === "top" && kind === "partition") walled.push(merged);
    }
    if (mode === "side") {
      floorLevel.value = floorTop;
      const face = floorFace(floorTop, floorFrom, floorTo);
      geoms.push(face);
      const m = toon("floor", null, WALL_SHADE);
      m.side = THREE.DoubleSide;
      // Inked along the floor's edge
      m.colorNode = mix(color(INK), m.colorNode as ReturnType<typeof color>, smoothstep(floorTop - 0.05, floorTop - 0.07, positionLocal.y));
      const mesh = new THREE.Mesh(face, m);
      mesh.name = "floor-face";
      mesh.frustumCulled = false;
      room.add(mesh);
    }
    // An inked outline round the furniture (and from above round the walls
    // across the cabin), folded with them
    const outlineOf = (list: THREE.BufferGeometry[], whole: boolean) => {
      const shapes = list.map((g) => {
        const bare = new THREE.BufferGeometry();
        bare.setAttribute("position", g.getAttribute("position"));
        if (g.index) bare.setIndex(g.index);
        const welded = mergeVertices(bare, 1e-3);
        welded.computeVertexNormals();
        return welded;
      });
      const hull = shapes.length ? mergeGeometries(shapes, false) : null;
      shapes.forEach((g) => g.dispose());
      if (!hull) return;
      geoms.push(hull);
      const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
      m.name = "cabin-ink";
      m.colorNode = color(INK);
      if (mode === "side") {
        m.positionNode = positionLocal.add(normalLocal.mul(CABIN_INK[mode]));
        m.opacityNode = select(nearKept, float(1), float(0));
        m.alphaTest = 0.5;
      } else {
        const width = whole ? foldScale(positionLocal).mul(CABIN_INK[mode]) : float(CABIN_INK[mode]);
        m.positionNode = fold(positionLocal, whole).add(normalLocal.mul(width));
        m.opacityNode = select(whole ? kept : stays, float(1), float(0));
        m.alphaTest = 0.5;
      }
      mats.push(m);
      const mesh = new THREE.Mesh(hull, m);
      mesh.name = "cabin-ink";
      mesh.frustumCulled = false;
      mesh.renderOrder = -1;
      room.add(mesh);
    };
    outlineOf(inked, true);
    outlineOf(walled, false);
    if (mode === "top") {
      // The chosen class's outline, gliding from one to the next
      const p = new THREE.PlaneGeometry(26, 6, 1, 60);
      p.rotateX(-Math.PI / 2);
      p.translate(0.4, 1.0, 0);
      geoms.push(p);
      const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false });
      m.name = "cabin-pick";
      // With `low`, the half nearer the camera slopes down to the floor, its
      // edge moved out past the window seats
      const near = toModel.mul(vec4(cameraPosition, 1)).z.sign();
      const out = clamp(positionLocal.z.mul(near).div(PICK_LOW_EDGE), 0, 1);
      m.positionNode = positionLocal.sub(vec3(0, pickLow.mul(out).mul(1.0 - CABIN_FLOOR - 0.03), 0));
      const mid = picked.x.add(picked.y).mul(0.5);
      const wide = picked.y.sub(picked.x).mul(0.5);
      const half = select(q.z.mul(near).greaterThan(0), mix(float(1.62), float(PICK_LOW_EDGE), pickLow), float(1.62));
      const c = q.x.sub(mid).abs().sub(wide).add(0.42);
      const e = q.z.abs().sub(half).add(0.42);
      const d = c.max(0).mul(c.max(0)).add(e.max(0).mul(e.max(0))).sqrt().add(c.max(e).min(0)).sub(0.42);
      const line = d.abs();
      const aa = fwidth(d).max(0.0001);
      const band = float(1).sub(smoothstep(float(0.05).sub(aa), float(0.05), line));
      const edge = float(1).sub(smoothstep(float(0.085).sub(aa), float(0.085), line));
      m.colorNode = mix(color(INK), color(PALETTE.magenta), band);
      m.opacityNode = edge.mul(pickedOn);
      mats.push(m);
      const mesh = new THREE.Mesh(p, m);
      mesh.name = "cabin-pick";
      mesh.frustumCulled = false;
      mesh.renderOrder = 5;
      room.add(mesh);
    }
  };

  // ------------------------------------------------------- moving it each frame
  const inverse = new THREE.Matrix4();
  const chain = Array.from({ length: BLOB_POINTS }, () => ({ x: -1e4, y: -1e4 }));
  const state = { open: 0, last: "", dim: 0, a: -100, b: 100, pickA: 0, pickB: 1, pickSet: false };

  const syncModel = (model: THREE.Object3D) => {
    model.updateWorldMatrix(true, false);
    inverse.copy(model.matrixWorld).invert();
    toModel.value.copy(inverse);
  };

  const place = (cu: number, cv: number, hu: number, hv: number, r: number) => {
    centre.value.set(cu, cv);
    half.value.set(hu, hv);
    round.value = Math.min(r, hu, hv);
    const key = `${cu.toFixed(3)} ${hu.toFixed(3)} ${hv.toFixed(3)}`;
    if (key !== state.last) {
      state.last = key;
      lip?.set(cu, cv, hu, hv, r);
    }
  };

  /** The hero's blob. The pointer is in px from the canvas's corner, `moved` how
   * long ago it last moved (seconds). Returns whether any skin can be cut */
  const hover = (model: THREE.Object3D, camera: THREE.Camera, pointer: { x: number; y: number } | null, moved: number, dpr: number, seconds: number, dt: number) => {
    syncModel(model);
    ratio.value = dpr;
    tick.value = seconds;
    const on = ready && !!pointer && moved < BLOB_HOLD;
    state.open += ((on ? 1 : 0) - state.open) * (1 - Math.exp(-BLOB_OPEN[on ? 0 : 1] * dt));
    chain.forEach((c, i) => {
      const to = i === 0 ? pointer : chain[i - 1];
      // Closed up: start again from wherever the pointer is
      if (to && state.open < 0.02 && i === 0) chain.forEach((each) => Object.assign(each, to));
      if (to) {
        const k = 1 - Math.exp(-BLOB_FOLLOW[i === 0 ? 0 : 1] * dt);
        c.x += (to.x - c.x) * k;
        c.y += (to.y - c.y) * k;
      }
      spots[i].value.set(c.x, c.y, state.open * (1 - 0.18 * i));
    });
    // The cut needs the field over 0.4 somewhere; the wobble adds at most 0.16
    const shown = state.open * BLOB_STRENGTH > BLOB_SHUT;
    group.visible = ready && shown;
    return shown;
  };

  /** The roof coming off, and which class is lit */
  const fromAbove = (model: THREE.Object3D, view: TopView, dt: number) => {
    syncModel(model);
    state.open = view.open;
    const shown = ready && view.open > 0.004;
    if (lip) lip.mesh.visible = shown;
    group.visible = shown;
    if (shown) {
      const e = THREE.MathUtils.smootherstep(view.open, 0, 1);
      const hz = THREE.MathUtils.lerp(TOP.hz, TOP_WIDE_HZ, THREE.MathUtils.smootherstep(view.wide ?? 0, 0, 1));
      place(TOP.x, 0, TOP.hx * e, Math.max(hz * e, 0.02), TOP.round * e);
    } else half.value.set(-1, -1);
    const ease = 1 - Math.exp(-11 * dt);
    const spot = CABIN_ZONES.find((z) => z.id === view.hover);
    const wantDim = spot ? 1 : 0;
    state.dim += (wantDim - state.dim) * ease;
    if (spot) {
      state.a = spot.from - CX - 0.12;
      state.b = spot.to - CX + 0.12;
    }
    zone.value.set(state.a, state.b);
    dim.value = state.dim * view.open;
    const out = view.lifted ? CABIN_SPANS.find((span) => span.id === view.lifted) : undefined;
    if (out) gone.value.set(out.from, out.to);
    else gone.value.set(1e3, -1e3);
    const fold = view.fold;
    CABIN_SPANS.forEach((span, i) => {
      spanAt[i].value = fold ? fold.at[i] : (span.from + span.to) / 2;
      spanScale[i].value = fold ? fold.scale[i] : 1;
      spanTall[i].value = fold ? fold.tall[i] : 1;
      spanSize[i].value = fold?.size ? fold.size[i] : 1;
    });
    /** Where a point along the cabin (model x, as built) is now */
    const along = (x: number) => {
      const i = CABIN_SPANS.findIndex((span) => x >= span.from && x <= span.to);
      if (!fold || i < 0) return x;
      const span = CABIN_SPANS[i];
      return fold.at[i] + (x - (span.from + span.to) / 2) * fold.scale[i];
    };
    const pick = CABIN_ZONES.find((z) => z.id === view.chosen) ?? CABIN_ZONES[3];
    const [pa, pb] = [along(pick.from - CX) - 0.02, along(pick.to - CX) + 0.02];
    if (!state.pickSet) {
      state.pickSet = true;
      state.pickA = pa;
      state.pickB = pb;
    }
    const glide = 1 - Math.exp(-9 * dt);
    state.pickA += (pa - state.pickA) * glide;
    state.pickB += (pb - state.pickB) * glide;
    picked.value.set(state.pickA, state.pickB);
    pickedOn.value = THREE.MathUtils.smoothstep(view.open, 0.72, 1);
    pickLow.value = view.low ?? 0;
    return shown;
  };

  half.value.set(-1, -1);
  return {
    seen,
    rim,
    group,
    inside,
    attach,
    addShell,
    hover,
    fromAbove,
    dispose: () => {
      mats.forEach((m) => m.dispose());
      geoms.forEach((g) => g.dispose());
    },
  };
}

export type Cutaway = ReturnType<typeof makeCutaway>;
