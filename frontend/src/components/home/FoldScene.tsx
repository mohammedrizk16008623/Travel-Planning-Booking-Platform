"use client";

// The 3D Z-fold travel brochure, rendered in three.js WebGPU
// (Stage.tsx) with the real Contrail airliner model (Airliner.tsx) coming in
// to land beside it. Four hinged cream paper panels carry the printed Tokyo
// itinerary (brochurePrint.ts: the inked illustrations with the days, times
// and stamps typeset round them). As the brochure unfolds (`target`,
// 0 folded .. 1 open), the alternating mountain/valley creases open smoothly,
// the flat lavender cast shadows slide across the table, a continuous 3D
// magenta route ribbon bends live over every crease, and the airliner, gear
// down, rides the wind with its contrail waving behind it.
//
// It is handled like paper: dragging turns and tilts it (`yaw`, `pitch`), the
// page under the pointer is picked out (`hover`, its edge inked magenta) and
// lifted towards the camera, and the whole brochure opens a little flatter
// while you read over it.
//
// Scrolling on (UnfoldedTrip.tsx) the airliner lands (`approach`): it comes
// down the glide path along the centreline of the runway painted behind the
// scene (arrival-airport.webp), flares, touches down on its main wheels,
// lowers its nose and rolls straight towards the camera until it stops close
// in front of it. The camera stands on the runway, so the plane is built in a
// frame taken from the painting: forward is the ray through the runway's
// vanishing point, the ground a little below the eye. Its wake catches the
// paper, which flutters, lifts and tumbles away (`wind`). The point under its
// nose is written to the `nose` element as --nose-x / --nose-y (px), so the
// day-by-day journal can sit just under it.
import { useFrame, useThree } from "@react-three/fiber";
import { Suspense, use, useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three/webgpu";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";
import { atan, color, float, mix, normalLocal, normalView, positionLocal, smoothstep, texture, uniform, uv, vec2, vec3 } from "three/tsl";
import Airliner from "@/components/scene/Airliner";
import { isLowEnd } from "@/components/scene/perfTier";
import { random, strokeBatch } from "@/components/scene/WindStreaks";
import Stage from "@/components/scene/Stage";
import { printBrochure } from "./brochurePrint";
import { paintRunwayMark } from "./runwayMark";
import { paintNoseTitle } from "./noseTitle";
import { viewShift } from "./viewShift";

// Brochure geometry (world units on the XZ table plane, +Y up)
const PANEL = 2.45;
const HALF = PANEL / 2;
// Where the camera stands, looking at the middle of the scene, and the line from there to it
const CAMERA_AT = [-0.2, 5.1, 8.8] as const;
const VIEW_AXIS = new THREE.Vector3(...CAMERA_AT).normalize();
const FOLD_CLOSED = 1.46; // radians (~84 deg: pressed together like a folded booklet)
const FOLD_OPEN = 0.41; // radians (~23.5 deg, sculptural Z-fold resting angle)
const FOLD_READ = 0.24; // radians, eased towards while the pointer is over a page
// World units per model metre
const PLANE_SCALE = 0.052;
// How the paper rests: stood up towards you, turned a little, set low in its box
const REST = { yaw: 0.3, pitch: 0.6, drop: 0.42 };
// Where the scene sits in the window-sized canvas: right of and below the
// section's title, a little smaller than the old boxed preview
const FRAME = { x: 0.75, y: -0.5, scale: 0.84 };
// In a window taller than it is wide the paper would shrink to fit across, so
// it lies on the diagonal there instead, and bigger: how far it is turned in
// the view (radians), how much bigger, and where it then sits. It goes from
// one to the other as the window's width over height falls between `from`
const TALL = { from: [0.95, 0.66] as const, roll: 0.5, scale: 1.44, x: 0.14, y: -0.82 };
// The runway's vanishing point in arrival-airport.webp (fractions of the
// image): the centre line runs straight down from it, so the camera stands on
// the centre line
const RUNWAY = { u: 0.503, v: 0.713 };
// The airliner model, in its own metres (nose -X, up +Y): wingspan, the main
// wheels' contact point, and the nose tip's distance ahead of and height
// above them
const SPAN = 33.5;
const MAIN_WHEELS = [1.4, -4.58] as const;
const NOSE_AHEAD = 16;
const NOSE_HIGH = 4.23;
const TAIL = 14;
// The nose wheels stand this far ahead of the main wheels (model metres)
const NOSE_WHEELS_AHEAD = 10.7;
// The butterfly painted on the runway (runwayMark.ts), worn white paint lying
// flat in front of where the plane stops: how wide it is (metres), how far
// ahead of the stopped plane's nose wheels its middle is, and how much of the
// paint shows
// "Tokyo, day by day" painted on the nose (noseTitle.ts), in model metres:
// the box of the nose it covers under the cockpit windows (middle and size,
// seen from straight ahead), and how it wraps: across, the lettering runs by
// angle round `centre` (a point inside the nose on its axis), `sweep`
// radians each way, so the ends of TOKYO turn away round the sides
const NOSE_TITLE = { at: [-12.4, -0.45, 0] as const, size: [4.6, 1.8, 5] as const, centre: -11.6, sweep: 1.3 };
// How far the lettering stands off the skin (model metres)
const TITLE_LIFT = 0.02;
// Under the lettering, at the bottom of the nose: where the journal hangs
const UNDER_TITLE = [-13.1, -1.5, 0] as const;
const MARK = { width: 19, ahead: 2.5, opacity: 0.78, aspect: 749 / 960 };
// The landing, in metres and fractions of the window:
//   eye         how high the camera stands above the runway
//   startWidth  how wide the plane looks where the approach begins
//   startRise   how far above the horizon it is drawn there (of the height)
//   touchWidth  how wide it looks as the wheels touch
//   touch       when they touch (of the approach's progress)
//   flare       how long the flare at the bottom of the glide is
//   pitch       nose up on the glide, extra nose up in the flare, on the ground
//   derotate    how much of the rollout it takes to lower the nose
//   noseAt      where the nose stops (of the height), leaving `journal` px
//               under it for the day-by-day journal
//   closest     the nearest it may stop (main wheels, metres)
const LANDING = {
  eye: 1.2,
  startWidth: 0.07,
  startRise: 0.12,
  touchWidth: 0.28,
  touch: 0.42,
  flare: 60,
  pitch: -0.05,
  flarePitch: 0.08,
  ground: 0.015,
  derotate: 0.25,
  noseAt: 0.3,
  journal: 500,
  closest: 20,
  // On narrow screens it comes closer, until the nose is this much of the
  // width (of at most `noseOf` px) wide, but never so close that the nose tip
  // rises above `top` px
  noseWidth: 0.5,
  noseOf: 520,
  top: 90,
};
// The fuselage's width (model metres)
const FUSELAGE = 4.2;
// The paper is drawn this much nearer the camera, shrunk by the same amount
// about it: it looks exactly the same, but stays in front of the landing
// plane and the runway mark (whose near end is only a few metres off) until
// the wind has taken it. About 0.2 world units out, clear of the near plane
const PAPER_NEAR = 0.02;
// The wind taking the paper, drawn like the hero's speed lines
// (scene/WindStreaks.tsx): pale strokes, pointed at both ends, rushing up and
// to the right past the paper while it goes. Stage units (a page is 2.45
// across): how many, how far round the paper they spread (x, y, depth), their
// length and thickness, seconds per pass, peak strength, and their slant
const GUSTS = {
  count: 24,
  spread: [5.5, 2.4, 1.6] as const,
  length: [2, 4.4] as const,
  width: [0.07, 0.16] as const,
  pass: [0.6, 1.1] as const,
  peak: [0.7, 1] as const,
  angle: 0.38,
};
// The view shakes as the plane lands right in front of it (px): a thump as
// the wheels hit, dying away over about half a second, then a steady rumble
// the whole time it is down, with a bump every `every` seconds or so (the
// runway's joints while it rolls, gusts off it once it has stopped), stronger
// while you scroll it along (`speed`: the share of the landing per second
// that counts as flat out). Stopped close by, its engines still run: the
// rumble and the gusts settle to `idle` of their rolling strength and never stop
const JOLT = { thump: 6, settle: 7, rumble: 1.6, bump: 2.6, every: 0.75, push: 1.6, speed: 0.18, idle: 0.6 };
// How far a page under the pointer comes towards the camera (world units)
const LIFT = 0.42;
// The pages flexing at their seams as the wind takes the paper (radians):
// how much while it shivers and once it is going, how much less the middle
// pages move than the outer ones, the ripple's speed and its step from page to
// page, and how far the wind bends both halves down about the middle seam
const FLEX = { shiver: 0.16, away: 0.42, inner: 0.35, speed: 8.5, step: 1.25, pull: 0.3 };

// Palette matching docs/design-direction.md and the fold art's #F8EADD paper
const INK = "#232A4D";
const MAGENTA = "#E2287E";
const PAPER_SHADE = "#D6CEE4";
const TABLE_SHADOW = "#ABA3C4";

// Once open, the pages stand just apart, like cards pinned up side by side
// (stage units; a page is 2.45 across). Folded they meet at their hinges, and
// ease apart as they finish opening (between these points of the eased unfold)
const GAP = 0.0;
const GAP_OPENS: [number, number] = [0.55, 0.95];
// The route, as on a corkboard: a pink pushpin in each page's stop and a pink
// string pulled tight from pin to pin. [page, u 0..1 across, v 0..1 (+ towards
// the viewer)], keeping off the print (brochurePrint.ts): the temple, over
// Fuji, between the two-day spread, the pagoda
const PINS: [number, number, number][] = [
  [0, 0.62, 0.74],
  [1, 0.5, 0.315],
  [2, 0.58, 0.355],
  [3, 0.62, 0.42],
];
// A pushpin's profile, turned round its needle: [radius, height] from the
// flange on the paper, up the waist, to the domed head (stage units, before
// PIN.scale); how far each leans, at random
// A corkboard pushpin: a small collar on the paper, a slim grip flaring
// out to a wide, flat cap
const PIN_PROFILE: [number, number][] = [
  [0, 0.03], [0.042, 0.03], [0.046, 0.042], [0.03, 0.06], [0.024, 0.1], [0.026, 0.16], [0.04, 0.19],
  [0.07, 0.205], [0.095, 0.214], [0.1, 0.232], [0.094, 0.25], [0.06, 0.258], [0, 0.26],
];
const PIN = { scale: 1.4, lean: 0.22, outline: 0.012 };
// The pins only go in once the paper is open (nothing could be pinned through
// a folded page): late in the unfold (of the eased 0..1) each drops in from
// `drop` above its page and pushes in, one after another, and the string runs
// out behind them from pin to pin
const PINNING = { first: 0.72, each: 0.06, takes: 0.1, drop: 0.55 };
const PIN_PINK = { base: "#F0479A", shade: "#B81C63", shine: "#FFD3E8" };
// The string, a thread laid on the paper: thickness, where it leaves the pin
// (height, before PIN.scale: at its collar), how far off the paper it lies,
// points along each span, sides round it
const STRING = { radius: 0.024, tie: 0.045, rest: 0.03, points: 40, sides: 8 };

// Shadow offset vector per unit height Y above the table (casts down-right)
const SHADOW_DX = 0.28;
const SHADOW_DZ = 0.44;

/** Read from the page's scroll (UnfoldedTrip.tsx) */
export type FoldProgress = {
  /** Desired unfold progress (0 folded .. 1 open) */
  unfold: number;
  /** The wind off the plane, 0 still .. 1 the paper blown clean away */
  wind: number;
  /** The plane's run at the camera, 0 on its approach .. 1 right in front */
  approach: number;
};

export type FoldControl = {
  /** Pointer offset -1..1 for gentle tilt and for picking a page */
  px: number;
  py: number;
  /** Whether the pointer is over the paper's canvas */
  inside: boolean;
  /** Turn and tilt from dragging, radians */
  yaw: number;
  pitch: number;
  calm: boolean;
};

type BrochureProps = {
  control: RefObject<FoldControl>;
  progress: RefObject<FoldProgress>;
  flightPath: RefObject<SVGPathElement | null>;
  /** The page under the pointer changed (-1: none) */
  onHover?: (page: number) => void;
  /** Given --nose-x / --nose-y: the plane's nose on screen, in px */
  nose?: RefObject<HTMLElement | null>;
};

/** Builds a thin border frame (4 thin strips) in the XZ plane so ink lines never collapse to 1px under WebGPU */
function makeBorderGeometry(size: number, thickness: number) {
  const h = size / 2;
  const t = thickness;
  const positions: number[] = [];
  const pushQuad = (x0: number, z0: number, x1: number, z1: number) => {
    positions.push(x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z0, x1, 0, z1, x0, 0, z1);
  };
  pushQuad(-h, -h, h, -h + t); // top edge
  pushQuad(-h, h - t, h, h); // bottom edge
  pushQuad(-h, -h, -h + t, h); // left edge
  pushQuad(h - t, -h, h, h); // right edge
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return geo;
}

/** Evaluates a point in brochure-local 3D space on panel `idx` at `(u, v)` for fold angle `theta` */
type Turn = {
  yaw: number;
  pitch: number;
  read: number;
  glow: number[];
  /** Each page's lift towards the camera, 0..1 */
  lift: number[];
  /** From the brochure towards the camera, in its own space */
  toward: THREE.Vector3;
  wind: number;
  approach: number;
  /** The landing worked out for this window (see `landingFrame`) */
  landing: Landing;
  /** How much the plane has grown on screen, 0 at the start .. 1 stopped */
  grow: number;
};

type Landing = {
  /** The camera, and from it: along the runway, and up off it (world) */
  cam: THREE.Vector3;
  along: THREE.Vector3;
  up: THREE.Vector3;
  /** Main wheels' distance from the camera (metres) where the approach
   * starts, where they touch and where the plane stops */
  start: number;
  touch: number;
  stop: number;
  /** Height gained per metre of the glide, before the flare */
  slope: number;
};

function Brochure({ control, progress, flightPath, onHover, nose }: BrochureProps) {
  const pages = use(printBrochure());
  const markPaint = use(paintRunwayMark());
  const titlePaint = use(paintNoseTitle());
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);

  const parts = useMemo(() => {
    const anisotropy = Math.min(16, (gl as unknown as { getMaxAnisotropy?: () => number }).getMaxAnisotropy?.() ?? 8);
    const textures = pages.map((page) => {
      const tex = new THREE.CanvasTexture(page);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = anisotropy;
      return tex;
    });

    // Root container rotated diagonally from bottom-left to top-right like Concept Image 2
    const stage = new THREE.Group();
    const brochure = new THREE.Group();
    stage.add(brochure);
    // Pulls the paper in towards the camera (PAPER_NEAR)
    const near = new THREE.Group();
    near.add(stage);

    // Base panel geometry in XZ plane (width PANEL along X, depth PANEL along Z)
    const panelGeo = new THREE.PlaneGeometry(PANEL, PANEL);
    panelGeo.rotateX(-Math.PI / 2);
    const borderGeo = makeBorderGeometry(PANEL + 0.022, 0.026);

    // Four hinged panels with subtle cel-shaded crease darkening on alternating slopes
    const shadeUniforms = textures.map(() => uniform(0));
    // 0..1 while the pointer is over a page
    const glowUniforms = textures.map(() => uniform(0));
    const panelMats = textures.map((tex, i) => {
      const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
      const sample = texture(tex, uv());
      // Gentle vignette/crease tint near the folding left/right edges
      const edgeDist = uv().x.min(float(1).sub(uv().x));
      const crease = float(1).sub(edgeDist.div(0.12).clamp(0, 1)).mul(0.14);
      const shaded = mix(sample.rgb, color(PAPER_SHADE), shadeUniforms[i].add(crease).clamp(0, 0.45).mul(float(1).sub(glowUniforms[i].mul(0.6))));
      m.colorNode = mix(shaded, color("#FFFBF4"), glowUniforms[i].mul(0.07));
      return m;
    });
    const borderMats = textures.map((_, i) => {
      const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
      m.colorNode = mix(color(INK), color(MAGENTA), glowUniforms[i]);
      return m;
    });

    const panelMeshes: THREE.Mesh[] = [];
    const panelGroups = panelMats.map((mat, i) => {
      const g = new THREE.Group();
      const mesh = new THREE.Mesh(panelGeo, mat);
      mesh.userData.page = i;
      panelMeshes.push(mesh);
      g.add(mesh);
      const border = new THREE.Mesh(borderGeo, borderMats[i]);
      border.position.y = 0.005;
      g.add(border);
      brochure.add(g);
      return g;
    });

    // Dynamic flat lavender cast shadows on the table (4 quads = 8 triangles)
    const shadowPos = new Float32Array(4 * 6 * 3);
    const shadowGeo = new THREE.BufferGeometry();
    shadowGeo.setAttribute("position", new THREE.BufferAttribute(shadowPos, 3));
    const shadowMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    shadowMat.colorNode = color(TABLE_SHADOW);
    // Fades as the paper lifts off the table
    const shadowOpacity = uniform(0.42);
    shadowMat.opacityNode = shadowOpacity;
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.frustumCulled = false;
    brochure.add(shadowMesh);

    // Cartoon shading for the pins and string: a lit side, a shaded side and
    // a glint, from a light up and to the left
    const toon = (tone: typeof PIN_PINK) => {
      const m = new THREE.MeshBasicNodeMaterial();
      const light = normalView.dot(vec3(-0.35, 0.6, 0.72).normalize());
      m.colorNode = mix(mix(color(tone.shade), color(tone.base), smoothstep(0.02, 0.1, light)), color(tone.shine), smoothstep(0.88, 0.92, light));
      return m;
    };
    const pinMat = toon(PIN_PINK);
    const needleMat = toon({ base: "#E4E7EF", shade: "#8B90A6", shine: "#FFFFFF" });
    // Inked outline: the back faces, pushed out a little
    const outlineMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
    outlineMat.colorNode = color(INK);
    outlineMat.positionNode = positionLocal.add(normalLocal.mul(PIN.outline));
    const pinGeo = new THREE.LatheGeometry(
      PIN_PROFILE.map(([r, h]) => new THREE.Vector2(r, h)),
      24,
    );
    const needleGeo = new THREE.CylinderGeometry(0.009, 0.006, 0.05, 8);
    needleGeo.translate(0, 0.025, 0);
    const pinRand = random(41);
    const pins = PINS.map(([page, u, v]) => {
      const pin = new THREE.Group();
      pin.add(new THREE.Mesh(pinGeo, pinMat), new THREE.Mesh(pinGeo, outlineMat), new THREE.Mesh(needleGeo, needleMat));
      pin.position.set((u - 0.5) * PANEL, 0.004, (v - 0.5) * PANEL);
      pin.rotation.set((pinRand() - 0.5) * 2 * PIN.lean, pinRand() * Math.PI * 2, (pinRand() - 0.5) * 2 * PIN.lean, "YXZ");
      pin.scale.setScalar(PIN.scale);
      pin.userData.rest = pin.position.y;
      panelGroups[page].add(pin);
      return pin;
    });

    // The string, one tube from the first pin to the last (rebuilt in place
    // every frame): rings of STRING.sides round STRING.points per span
    const spans = PINS.length - 1;
    const ringCount = spans * STRING.points;
    const stringPos = new Float32Array(ringCount * STRING.sides * 3);
    const stringNormal = new Float32Array(ringCount * STRING.sides * 3);
    const stringIndex: number[] = [];
    for (let r = 0; r < ringCount - 1; r++) {
      for (let k = 0; k < STRING.sides; k++) {
        const a = r * STRING.sides + k;
        const b = r * STRING.sides + ((k + 1) % STRING.sides);
        stringIndex.push(a, a + STRING.sides, b, b, a + STRING.sides, b + STRING.sides);
      }
    }
    const stringGeo = new THREE.BufferGeometry();
    stringGeo.setAttribute("position", new THREE.BufferAttribute(stringPos, 3));
    stringGeo.setAttribute("normal", new THREE.BufferAttribute(stringNormal, 3));
    stringGeo.setIndex(stringIndex);
    const stringMat = toon({ base: "#E2287E", shade: "#9E1655", shine: "#FF9CCB" });
    const stringMesh = new THREE.Mesh(stringGeo, stringMat);
    stringMesh.frustumCulled = false;
    brochure.add(stringMesh);

    // In world space, not the stage: it lands on the painted runway
    const planePivot = new THREE.Group();

    // The wind's streaks, round the paper as it goes (they move with it)
    const gustRand = random(23);
    const pickIn = ([a, b]: readonly [number, number]) => a + (b - a) * gustRand();
    const gusts = Array.from({ length: GUSTS.count }, (_, i) => ({
      bend: (gustRand() - 0.5) * 0.08,
      x: (gustRand() * 2 - 1) * GUSTS.spread[0],
      // Spread up the paper evenly, jittered, so they don't bunch up
      y: (((i + 0.5) / GUSTS.count) * 2 - 1) * GUSTS.spread[1] + (gustRand() - 0.5) * 0.3,
      z: (gustRand() * 2 - 1) * GUSTS.spread[2],
      length: pickIn(GUSTS.length),
      width: pickIn(GUSTS.width),
      pass: pickIn(GUSTS.pass),
      peak: pickIn(GUSTS.peak),
      phase: gustRand(),
    }));
    const gustBatch = strokeBatch(
      gusts.map((g) => g.bend),
      "#FFFFFF",
      (u) => smoothstep(0, 0.2, u).mul(smoothstep(1, 0.85, u)),
    );
    gustBatch.mesh.renderOrder = 2;
    stage.add(gustBatch.mesh);
    const gustTurn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), GUSTS.angle);
    const gustDir = new THREE.Vector3(Math.cos(GUSTS.angle), Math.sin(GUSTS.angle), 0);
    const gustAt = new THREE.Vector3();
    const gustSize = new THREE.Vector3();
    const gustPlace = new THREE.Matrix4();

    // The runway mark: a flat quad on the runway, drawn before the plane and
    // without writing depth, so the wheels stand on it
    const markTex = markPaint ? new THREE.CanvasTexture(markPaint) : null;
    if (markTex) {
      markTex.colorSpace = THREE.SRGBColorSpace;
      markTex.anisotropy = anisotropy;
    }
    // The nose lettering's material; its geometry is cut from the fuselage once
    // the model has loaded (useFrame below)
    const titleTex = titlePaint ? new THREE.CanvasTexture(titlePaint) : null;
    if (titleTex) {
      titleTex.colorSpace = THREE.SRGBColorSpace;
      titleTex.anisotropy = anisotropy;
    }
    // No depth bias: on the steep sides of the nose it grows big enough to
    // pull the letters through the paper in front; the geometry is lifted off
    // the skin instead (TITLE_LIFT)
    const titleMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    if (titleTex) {
      // Wrapped round the nose, worked out for every pixel from where it is on
      // the skin (model space): across by the angle round NOSE_TITLE.centre,
      // up by height
      const across = atan(positionLocal.z, float(NOSE_TITLE.centre).sub(positionLocal.x)).div(2 * NOSE_TITLE.sweep).add(0.5);
      const up = positionLocal.y.sub(NOSE_TITLE.at[1]).div(NOSE_TITLE.size[1]).add(0.5);
      const ink = texture(titleTex, vec2(across, up));
      titleMat.colorNode = ink.rgb;
      titleMat.opacityNode = ink.a;
    }

    const markGeo = new THREE.PlaneGeometry(1, 1);
    const markMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    markMat.colorNode = color("#FFFBF2");
    markMat.opacityNode = markTex ? texture(markTex, uv()).a.mul(MARK.opacity) : float(0);
    const mark = new THREE.Mesh(markGeo, markMat);
    mark.renderOrder = -2;
    mark.visible = !!markTex;

    // Reusable scratch vectors for zero-GC per-frame fold updates
    // The string's path, in the paper's space: the waypoints of one span,
    // its points, and each point's frame
    const ways = Array.from({ length: 4 }, () => new THREE.Vector3());
    const path = Array.from({ length: ringCount }, () => new THREE.Vector3());
    const tangent = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const binormal = new THREE.Vector3();
    const sideways = new THREE.Vector3(0, 0, 1);
    const spoke = new THREE.Vector3();
    /** A point on a page, given in that page's own space, in the paper's */
    const onPage = (page: number, x: number, y: number, z: number, out: THREE.Vector3) =>
      out.set(x, y, z).applyMatrix4(panelGroups[page].matrix);
    /** Where the string is tied round a pin, in the paper's space */
    const tie = (i: number, out: THREE.Vector3) => {
      pins[i].updateMatrix();
      return out.set(0, STRING.tie, 0).applyMatrix4(pins[i].matrix).applyMatrix4(panelGroups[PINS[i][0]].matrix);
    };
    const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const lifted = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const across = new THREE.Vector3();
    // Each page's angle and the seams between them (see updateFold)
    const tilt = [0, 0, 0, 0];
    const seam = Array.from({ length: 5 }, () => new THREE.Vector2());
    const basis = new THREE.Matrix4();
    const pose = new THREE.Euler();
    const attitude = new THREE.Quaternion();
    const wheels = new THREE.Vector3();
    let lastShadowKey = "";
    let lastStringKey = "";

    const updateFold = (u: number, t: number, px: number, py: number, aspect: number, turn: Turn) => {
      const e = THREE.MathUtils.smootherstep(u, 0, 1);
      // The wind: first the paper shivers and lifts at the edges, then it goes
      const w = turn.wind;
      const shiver = Math.sin(Math.PI * Math.min(1, w * 1.4));
      const away = THREE.MathUtils.smoothstep(w, 0.3, 1) ** 2;
      const theta =
        THREE.MathUtils.lerp(THREE.MathUtils.lerp(FOLD_CLOSED, FOLD_OPEN, e), FOLD_READ, turn.read * e) +
        shiver * (0.1 * Math.sin(t * 13) + 0.05 * Math.sin(t * 29 + 1)) +
        away * 0.35;
      const dx = PANEL * Math.cos(theta);
      const dy = PANEL * Math.sin(theta);
      const gap = GAP * THREE.MathUtils.smoothstep(e, GAP_OPENS[0], GAP_OPENS[1]);

      const fits = Math.min(1, aspect / 1.72);
      const tall = THREE.MathUtils.smoothstep(TALL.from[0] - aspect, 0, TALL.from[0] - TALL.from[1]);
      stage.scale.setScalar(Math.min(0.91, aspect / 1.72) * FRAME.scale * THREE.MathUtils.lerp(1, TALL.scale, tall));
      stage.position.set(THREE.MathUtils.lerp(0.12 + FRAME.x * fits, TALL.x, tall), THREE.MathUtils.lerp(-0.18 + FRAME.y, TALL.y, tall), 0);
      stage.quaternion.setFromAxisAngle(VIEW_AXIS, TALL.roll * tall);
      // While it opens it also settles: from a little lower and more turned
      // Blown off to the right and up, past the camera
      brochure.position.set(away * 12, -REST.drop - (1 - e) * 0.35 + away * 4 + shiver * 0.12, away * 3);
      brochure.rotation.y = REST.yaw + px * 0.08 + turn.yaw + (1 - e) * 0.45 + away * 1.2;
      brochure.rotation.x = REST.pitch + py * 0.05 + turn.pitch - away * 0.6 + shiver * 0.05 * Math.sin(t * 9 + 1);
      brochure.rotation.z = -away * 1.5 + shiver * 0.07 * Math.sin(t * 11);
      const shadowAlpha = 0.42 * (1 - THREE.MathUtils.clamp(w * 4, 0, 1));
      shadowOpacity.value = shadowAlpha;
      shadowMesh.visible = shadowAlpha > 0.0001;
      // The gusts: in as the wind gets up, gone once the paper is
      const blow = THREE.MathUtils.smoothstep(w, 0.02, 0.15) * (1 - THREE.MathUtils.smoothstep(w, 0.8, 1));
      gustBatch.mesh.visible = blow > 0;
      if (blow > 0) {
        gusts.forEach((g, i) => {
          const k = (t / g.pass + g.phase) % 1;
          // Rushing along itself, from behind the paper to past it
          const slide = (k - 0.5) * 2.2 * g.length;
          gustAt
            .set(brochure.position.x + g.x, brochure.position.y + 0.4 + g.y, brochure.position.z + g.z)
            .addScaledVector(gustDir, slide - g.length / 2);
          gustBatch.place(i, gustPlace.compose(gustAt, gustTurn, gustSize.set(g.length, g.width, 1)));
          gustBatch.opacity[i] = Math.sin(Math.PI * k) ** 1.5 * g.peak * blow;
        });
        gustBatch.changed();
      }
      turn.glow.forEach((g, i) => (glowUniforms[i].value = g));
      // A page under the pointer comes towards the camera
      turn.lift.forEach((l, i) => lifted[i].copy(turn.toward).multiplyScalar(LIFT * l));

      // Update each hinged panel & its projected lavender table shadow
      // In the wind the pages flex at their seams: each hinge gets its own
      // angle, a ripple running along the paper, the outer pages flapping
      // most. The chain is laid from the middle seam out, so it stays put
      const flap = FLEX.shiver * shiver + FLEX.away * away;
      for (let i = 0; i < 4; i++) {
        const outer = FLEX.inner + (1 - FLEX.inner) * (Math.abs(i - 1.5) / 1.5);
        const ripple = Math.sin(t * FLEX.speed + i * FLEX.step) + 0.45 * Math.sin(t * FLEX.speed * 1.9 + i * FLEX.step * 1.7 + 1);
        const pull = FLEX.pull * away * (i < 2 ? 1 : -1);
        tilt[i] = (i % 2 === 0 ? theta : -theta) + flap * outer * ripple + pull;
      }
      seam[2].set(0, 0);
      for (let i = 2; i < 4; i++) seam[i + 1].set(seam[i].x + PANEL * Math.cos(tilt[i]) + gap, seam[i].y + PANEL * Math.sin(tilt[i]));
      for (let i = 1; i >= 0; i--) seam[i].set(seam[i + 1].x - PANEL * Math.cos(tilt[i]) - gap, seam[i + 1].y - PANEL * Math.sin(tilt[i]));

      const shadowKey = `${theta.toFixed(5)}|${gap.toFixed(5)}`;
      const updateShadow = shadowMesh.visible && shadowKey !== lastShadowKey;
      let sIdx = 0;
      for (let i = 0; i < 4; i++) {
        const upSlope = i % 2 === 0;
        const g = panelGroups[i];
        g.position.set((seam[i].x + seam[i + 1].x) / 2, (seam[i].y + seam[i + 1].y) / 2, 0).add(lifted[i]);
        g.rotation.z = tilt[i];
        g.scale.setScalar(1 + 0.04 * turn.lift[i]);
        g.updateMatrix();
        // Down-facing slopes receive subtle lavender cel-shade proportional to fold steepness
        shadeUniforms[i].value = upSlope ? 0.0 : THREE.MathUtils.clamp((theta / 1.2) * 0.34, 0.08, 0.36);

        if (updateShadow) {
          // Project the 4 panel corners onto table Y = -0.02
          const xL = (i - 2) * dx + (i - 1.5) * gap;
          const xR = xL + dx;
          const yL = upSlope ? 0 : dy;
          const yR = upSlope ? dy : 0;
          corners[0].set(xL + yL * SHADOW_DX, -0.02, -HALF + yL * SHADOW_DZ);
          corners[1].set(xR + yR * SHADOW_DX, -0.02, -HALF + yR * SHADOW_DZ);
          corners[2].set(xR + yR * SHADOW_DX, -0.02, HALF + yR * SHADOW_DZ);
          corners[3].set(xL + yL * SHADOW_DX, -0.02, HALF + yL * SHADOW_DZ);
          const tris = [0, 1, 2, 0, 2, 3];
          for (const k of tris) {
            shadowPos[sIdx++] = corners[k].x;
            shadowPos[sIdx++] = corners[k].y;
            shadowPos[sIdx++] = corners[k].z;
          }
        }
      }
      if (updateShadow) {
        lastShadowKey = shadowKey;
        shadowGeo.attributes.position.needsUpdate = true;
      }

      // Pinning, once it is open
      pins.forEach((pin, i) => {
        const from = PINNING.first + PINNING.each * i;
        const k = THREE.MathUtils.smoothstep(e, from, from + PINNING.takes);
        pin.visible = k > 0;
        pin.position.y = pin.userData.rest + (1 - k) ** 2 * PINNING.drop;
        // A little squash as it pushes home
        pin.scale.set(PIN.scale, PIN.scale * (1 - 0.18 * Math.sin(Math.PI * THREE.MathUtils.smoothstep(k, 0.75, 1))), PIN.scale);
      });
      // The string runs out behind them: to each pin as it lands
      const lastIn = PINNING.first + PINNING.each * (PINS.length - 1) + PINNING.takes;
      const firstIn = PINNING.first + PINNING.takes;
      const run = THREE.MathUtils.clamp((e - firstIn) / (lastIn - firstIn), 0, 1);
      stringMesh.visible = run > 0;
      if (!stringMesh.visible) return;
      const liftedAny = turn.lift[0] > 1e-4 || turn.lift[1] > 1e-4 || turn.lift[2] > 1e-4 || turn.lift[3] > 1e-4;
      const stringKey = `${theta.toFixed(5)}|${e.toFixed(5)}|${gap.toFixed(5)}|${turn.lift[0].toFixed(4)}|${turn.lift[1].toFixed(4)}|${turn.lift[2].toFixed(4)}|${turn.lift[3].toFixed(4)}${liftedAny ? `|${turn.toward.x.toFixed(4)}|${turn.toward.y.toFixed(4)}|${turn.toward.z.toFixed(4)}` : ""}`;
      if (stringKey === lastStringKey) return;
      lastStringKey = stringKey;

      // The string lies on the paper: from a pin's collar along its page to
      // the edge, across the gap to the next page, and along that to the next
      // pin, so it never passes through a page however it is folded
      let n = 0;
      for (let i = 0; i < spans; i++) {
        const [pa, ua, va] = PINS[i];
        const [, ub, vb] = PINS[i + 1];
        const runA = (1 - ua) * PANEL;
        const runB = ub * PANEL;
        const z = ((va - 0.5) + ((vb - va) * runA) / (runA + runB)) * PANEL;
        tie(i, ways[0]);
        onPage(pa, HALF - 0.004, STRING.rest, z, ways[1]);
        onPage(pa + 1, -HALF + 0.004, STRING.rest, z, ways[2]);
        tie(i + 1, ways[3]);
        const count = 4;
        // Even steps along its length
        let length = 0;
        for (let k = 1; k < count; k++) length += ways[k].distanceTo(ways[k - 1]);
        let leg = 1;
        let walked = 0;
        for (let k = 0; k < STRING.points; k++, n++) {
          // The last span ends on its pin; the others leave it to the next
          const want = (k / (i === spans - 1 ? STRING.points - 1 : STRING.points)) * length;
          while (leg < count - 1 && walked + ways[leg].distanceTo(ways[leg - 1]) < want) {
            walked += ways[leg].distanceTo(ways[leg - 1]);
            leg++;
          }
          const piece = ways[leg].distanceTo(ways[leg - 1]);
          const f = piece > 0 ? THREE.MathUtils.clamp((want - walked) / piece, 0, 1) : 0;
          path[n].lerpVectors(ways[leg - 1], ways[leg], f);
        }
      }
      // Not run out yet: the rest of it bunched at its end
      const reach = Math.round(run * (ringCount - 1));
      for (let r = reach + 1; r < ringCount; r++) path[r].copy(path[reach]);
      const radius = STRING.radius * (1 + 0.04 * Math.max(...turn.lift));
      for (let r = 0; r < ringCount; r++) {
        tangent.subVectors(path[Math.min(r + 1, ringCount - 1)], path[Math.max(r - 1, 0)]);
        if (tangent.lengthSq() < 1e-10) tangent.set(1, 0, 0);
        tangent.normalize();
        normal.crossVectors(tangent, sideways);
        if (normal.lengthSq() < 1e-6) normal.set(0, 1, 0);
        normal.normalize();
        binormal.crossVectors(tangent, normal);
        for (let k = 0; k < STRING.sides; k++) {
          const a = (k / STRING.sides) * Math.PI * 2;
          spoke.copy(normal).multiplyScalar(Math.cos(a)).addScaledVector(binormal, Math.sin(a));
          const o = (r * STRING.sides + k) * 3;
          stringNormal[o] = spoke.x;
          stringNormal[o + 1] = spoke.y;
          stringNormal[o + 2] = spoke.z;
          stringPos[o] = path[r].x + spoke.x * radius;
          stringPos[o + 1] = path[r].y + spoke.y * radius;
          stringPos[o + 2] = path[r].z + spoke.z * radius;
        }
      }
      stringGeo.attributes.position.needsUpdate = true;
      stringGeo.attributes.normal.needsUpdate = true;

    };

    // The landing. Down the glide path the drawn size grows evenly (1 /
    // distance moves evenly); the height follows a straight glide that
    // rounds out into the flare. On the ground it rolls on, braking, to stop
    const updatePlane = (t: number, turn: Turn) => {
      const l = turn.landing;
      const a = turn.approach;
      const L = LANDING;
      const glide = Math.min(1, a / L.touch);
      const roll = THREE.MathUtils.clamp((a - L.touch) / (1 - L.touch), 0, 1);
      let at: number;
      let height = 0;
      if (a < L.touch) {
        at = 1 / THREE.MathUtils.lerp(1 / l.start, 1 / l.touch, glide);
        const d = at - l.touch;
        height = (l.slope * d * d) / (d + L.flare);
      } else {
        at = l.stop + (l.touch - l.stop) * (1 - roll) ** 2;
      }
      turn.grow = THREE.MathUtils.clamp((1 / at - 1 / l.start) / (1 / l.stop - 1 / l.start), 0, 1);
      const pitch =
        a < L.touch
          ? L.pitch - L.flarePitch * THREE.MathUtils.smoothstep(glide, 0.7, 1)
          : THREE.MathUtils.lerp(L.pitch - L.flarePitch, L.ground, THREE.MathUtils.smoothstep(roll, 0, L.derotate));
      // Bumped about by the air while it flies (a slow swell that comes and
      // goes, quicker jolts on top), steady once it is down
      const air = 1 - THREE.MathUtils.smoothstep(a, L.touch * 0.85, L.touch);
      const gust = (0.55 + 0.45 * Math.sin(t * 0.37) * Math.sin(t * 0.23 + 1.3)) * air;
      const shake = (f: number, phase: number) => Math.sin(t * f + phase) + 0.5 * Math.sin(t * f * 2.3 + phase * 1.7) + 0.25 * Math.sin(t * f * 5.1 + phase * 0.6);
      // Model axes onto the runway: X (tail) away along it, Y up, Z across
      across.crossVectors(l.along, l.up);
      basis.makeBasis(l.along, l.up, across);
      planePivot.quaternion.setFromRotationMatrix(basis);
      attitude.setFromEuler(pose.set(0.06 * gust * shake(2.6, 0), 0.02 * gust * shake(1.9, 1.1), pitch + 0.02 * gust * shake(2.3, 3.4), "YZX"));
      planePivot.quaternion.multiply(attitude);
      // Put the main wheels where they belong: on the centre line, `at` out,
      // `height` up off the runway
      wheels.set(MAIN_WHEELS[0], MAIN_WHEELS[1], 0).multiplyScalar(PLANE_SCALE).applyQuaternion(planePivot.quaternion);
      planePivot.position
        .copy(l.cam)
        .addScaledVector(l.along, at * PLANE_SCALE)
        .addScaledVector(l.up, (height - L.eye + 0.5 * gust * shake(2.1, 2.2)) * PLANE_SCALE)
        .addScaledVector(across, 0.6 * gust * shake(1.7, 0.4) * PLANE_SCALE)
        .sub(wheels);
    };

    const dispose = () => {
      panelGeo.dispose();
      borderGeo.dispose();
      panelMats.forEach((m) => m.dispose());
      borderMats.forEach((m) => m.dispose());
      textures.forEach((tex) => tex.dispose());
      shadowGeo.dispose();
      shadowMat.dispose();
      pinGeo.dispose();
      needleGeo.dispose();
      pinMat.dispose();
      needleMat.dispose();
      outlineMat.dispose();
      stringGeo.dispose();
      stringMat.dispose();
      markGeo.dispose();
      markMat.dispose();
      markTex?.dispose();
      titleTex?.dispose();
      gustBatch.dispose();
      titleMat.dispose();
    };

    // Lay the mark flat on the runway in front of where the plane stops, the
    // logo's top away from the camera
    const markAcross = new THREE.Vector3();
    const markBasis = new THREE.Matrix4();
    const updateMark = (l: Landing) => {
      markAcross.crossVectors(l.along, l.up);
      markBasis.makeBasis(markAcross, l.along, l.up);
      mark.quaternion.setFromRotationMatrix(markBasis);
      const middle = l.stop - NOSE_WHEELS_AHEAD - MARK.ahead;
      // A few millimetres above the runway
      mark.position.copy(l.cam).addScaledVector(l.along, middle * PLANE_SCALE).addScaledVector(l.up, (0.01 - LANDING.eye) * PLANE_SCALE);
      mark.scale.set(MARK.width * PLANE_SCALE, MARK.width * MARK.aspect * PLANE_SCALE, 1);
    };

    return { near, stage, brochure, planePivot, mark, titleMat, hasTitle: !!titleTex, panelMeshes, updateFold, updatePlane, updateMark, dispose };
  }, [pages, markPaint, titlePaint, gl]);

  // The lettering on the nose, cut from the fuselage's paint once it is there
  const title = useRef<THREE.Mesh | null>(null);
  useEffect(
    () => () => {
      title.current?.geometry.dispose();
      title.current?.removeFromParent();
      title.current = null;
      parts.dispose();
    },
    [parts],
  );

  const eased = useRef(0.15);
  const px = useRef(0);
  const py = useRef(0);
  const gear = useRef(1);
  // Thinner outlines as the plane comes close and grows
  const ink = useRef(0.18);
  const projected = useMemo(() => ({ tail: new THREE.Vector3(), behind: new THREE.Vector3(), nose: new THREE.Vector3(), camera: new THREE.Vector3() }), []);
  const previousNose = useRef("");
  const previousPath = useRef("");
  const previousTrailOpacity = useRef("");
  const pick = useMemo(() => ({ ray: new THREE.Raycaster(), at: new THREE.Vector2() }), []);
  const hovered = useRef(-1);
  const turn = useRef<Turn>({
    yaw: 0,
    pitch: 0,
    read: 0,
    glow: [0, 0, 0, 0],
    lift: [0, 0, 0, 0],
    toward: new THREE.Vector3(0, 1, 0),
    wind: 0,
    approach: 0,
    landing: { cam: new THREE.Vector3(), along: new THREE.Vector3(0, 0, -1), up: new THREE.Vector3(0, 1, 0), start: 400, touch: 90, stop: 30, slope: 0.1 },
    grow: 0,
  });
  // Where the runway's vanishing point is drawn, in canvas px, measured once
  // per window size from the painting
  const runway = useRef({ key: "", x: 0, y: 0 });
  // How far the view has panned to follow the plane in (px), and as last
  // written to the page
  const pan = useRef(0);
  const previousPan = useRef("");
  const shake = useRef({ approach: -1, thump: 0, rumble: 0, push: 0, bump: 0, next: 0, key: "" });
  const hoverCallback = useRef(onHover);
  useEffect(() => {
    hoverCallback.current = onHover;
  }, [onHover]);

  useFrame(({ camera, clock }, dt) => {
    const step = Math.min(dt, 0.1);
    const c = control.current;
    const s = progress.current;
    eased.current = c.calm ? s.unfold : THREE.MathUtils.damp(eased.current, s.unfold, 5.2, step);
    px.current = THREE.MathUtils.damp(px.current, c.px, 4.5, step);
    py.current = THREE.MathUtils.damp(py.current, c.py, 4.5, step);
    const aspect = size.width / Math.max(1, size.height);

    // The page under the pointer, from where the paper was drawn last frame
    // (none once the wind has it)
    let page = -1;
    if (c.inside && s.wind < 0.04) {
      pick.ray.setFromCamera(pick.at.set(c.px, -c.py), camera);
      const hit = pick.ray.intersectObjects(parts.panelMeshes, false)[0];
      page = hit ? (hit.object.userData.page as number) : -1;
    }
    if (page !== hovered.current) {
      hovered.current = page;
      hoverCallback.current?.(page);
    }
    const t = turn.current;
    const rate = c.calm ? Infinity : 6;
    t.yaw = THREE.MathUtils.damp(t.yaw, c.yaw, rate, step);
    t.pitch = THREE.MathUtils.damp(t.pitch, c.pitch, rate, step);
    t.read = THREE.MathUtils.damp(t.read, page >= 0 ? 1 : 0, c.calm ? Infinity : 3.2, step);
    t.glow.forEach((g, i) => (t.glow[i] = THREE.MathUtils.damp(g, i === page ? 1 : 0, c.calm ? Infinity : 9, step)));
    t.lift.forEach((l, i) => (t.lift[i] = THREE.MathUtils.damp(l, i === page ? 1 : 0, c.calm ? Infinity : 7, step)));
    t.wind = c.calm ? s.wind : THREE.MathUtils.damp(t.wind, s.wind, 4, step);
    t.approach = c.calm ? s.approach : THREE.MathUtils.damp(t.approach, s.approach, 4, step);
    parts.near.scale.setScalar(PAPER_NEAR);
    parts.near.position.copy(camera.position).multiplyScalar(1 - PAPER_NEAR);
    parts.brochure.updateWorldMatrix(true, false);
    t.toward.copy(parts.brochure.worldToLocal(projected.camera.copy(camera.position))).normalize();
    const W = size.width;
    const H = size.height;
    const noseEl = nose?.current;
    const sizeKey = `${W}x${H}`;
    if (runway.current.key !== sizeKey && W && H) {
      const box = noseEl?.parentElement?.querySelector(".journey-airport img")?.getBoundingClientRect();
      const canvas = gl.domElement.getBoundingClientRect();
      runway.current =
        box && box.width
          ? { key: sizeKey, x: box.left - canvas.left - pan.current + RUNWAY.u * box.width, y: box.top - canvas.top + RUNWAY.v * box.height }
          : { key: "", x: W * 0.5, y: H * 0.7 };
    }
    // While it rolls in, the view turns to follow it until the runway's centre
    // line is in the middle; the painting turns with it (--pan on the stage)
    const rolled = THREE.MathUtils.clamp((t.approach - LANDING.touch) / (1 - LANDING.touch), 0, 1);
    pan.current = (W / 2 - runway.current.x) * THREE.MathUtils.smoothstep(rolled, 0.3, 1);
    const panKey = `${pan.current.toFixed(1)}px`;
    const stageEl = noseEl?.parentElement;
    if (stageEl && panKey !== previousPan.current) {
      previousPan.current = panKey;
      stageEl.style.setProperty("--pan", panKey);
    }
    // The jolt of the landing (--shake-x/y on the stage move the painting and
    // the scene together, like the camera being knocked)
    const j = shake.current;
    const now = clock.getElapsedTime();
    const down = t.approach >= LANDING.touch;
    // (not on the first frame, when the page may open already past it)
    const first = j.approach < 0;
    if (down && !first && j.approach < LANDING.touch) j.thump = 1;
    const rolling = down && !first ? Math.abs(t.approach - j.approach) / Math.max(step, 1e-3) / JOLT.speed : 0;
    j.approach = t.approach;
    j.thump *= Math.exp(-JOLT.settle * step);
    // Down and close: full while it rolls, then its engines idling.
    // On ultra-low-end devices, let the idle rumble settle to 0 once parked so
    // the stage stops re-compositing at 60fps indefinitely.
    const lowEnd = isLowEnd();
    const idleStrength = lowEnd ? 0 : JOLT.idle;
    const close = down ? THREE.MathUtils.lerp(1, idleStrength, THREE.MathUtils.smoothstep(rolled, 0.8, 1)) : 0;
    j.rumble = THREE.MathUtils.damp(j.rumble, close, 6, step);
    j.push = THREE.MathUtils.damp(j.push, Math.min(1, rolling) * close, 10, step);
    // The runway's joints, one after another while it rolls
    j.bump *= Math.exp(-12 * step);
    if (close > 0.05 && now >= j.next) {
      j.bump = 0.6 + 0.4 * Math.abs(Math.sin(now * 12.9898) % 1);
      j.next = now + JOLT.every * (0.7 + 0.6 * Math.abs(Math.sin(now * 78.233) % 1));
    }
    let sx = 0;
    let sy = 0;
    if (!c.calm) {
      const thump = JOLT.thump * j.thump + JOLT.bump * j.bump * j.rumble;
      const rumble = JOLT.rumble * j.rumble + JOLT.push * j.push;
      sx = 0.35 * thump * Math.sin(now * 31 + 0.8) + rumble * (Math.sin(now * 47) + 0.6 * Math.sin(now * 71 + 1.3)) / 1.6;
      sy = thump * Math.sin(now * 38) + rumble * (Math.sin(now * 53 + 0.7) + 0.6 * Math.sin(now * 83 + 2.1)) / 1.6;
    }
    // The sky behind the page turns and shakes with the view
    viewShift.x = pan.current + sx;
    viewShift.y = sy;
    const shakeKey = `${sx.toFixed(1)}px ${sy.toFixed(1)}px`;
    if (stageEl && shakeKey !== j.key) {
      j.key = shakeKey;
      stageEl.style.setProperty("--shake-x", `${sx.toFixed(1)}px`);
      stageEl.style.setProperty("--shake-y", `${sy.toFixed(1)}px`);
    }
    landingFrame(t.landing, camera as THREE.PerspectiveCamera, W, H, runway.current.x + pan.current, runway.current.y);
    parts.updateMark(t.landing);
    if (!title.current && parts.hasTitle) {
      const hull = parts.planePivot.getObjectByName("still-paint") as THREE.Mesh | undefined;
      if (hull) {
        // Projected in the hull's own (model) space: a stand-in mesh with no
        // transform, so the geometry comes out ready to hang on the hull
        const geometry = new DecalGeometry(
          new THREE.Mesh(hull.geometry),
          new THREE.Vector3(...NOSE_TITLE.at),
          new THREE.Euler(0, -Math.PI / 2, 0),
          new THREE.Vector3(...NOSE_TITLE.size),
        );
        // Lift it a little off the skin along the surface, so the two don't
        // flicker through each other
        const position = geometry.getAttribute("position");
        const normal = geometry.getAttribute("normal");
        for (let i = 0; i < position.count; i++) {
          position.setXYZ(
            i,
            position.getX(i) + normal.getX(i) * TITLE_LIFT,
            position.getY(i) + normal.getY(i) * TITLE_LIFT,
            position.getZ(i) + normal.getZ(i) * TITLE_LIFT,
          );
        }
        const lettering = new THREE.Mesh(geometry, parts.titleMat);
        lettering.renderOrder = 1;
        hull.add(lettering);
        title.current = lettering;
      }
    }
    const time = c.calm ? 0 : clock.elapsedTime;
    parts.updatePlane(time, t);
    ink.current = THREE.MathUtils.lerp(0.18, 0.05, THREE.MathUtils.smoothstep(t.grow, 0, 1));
    parts.updateFold(eased.current, time, px.current, py.current, aspect, t);

    // The nose on screen, for the journal under it
    if (noseEl && size.width) {
      parts.planePivot.updateWorldMatrix(true, false);
      const n = parts.planePivot
        .localToWorld(projected.nose.set(UNDER_TITLE[0] * PLANE_SCALE, UNDER_TITLE[1] * PLANE_SCALE, UNDER_TITLE[2] * PLANE_SCALE))
        .project(camera);
      const key = `${((n.x + 1) * size.width * 0.5).toFixed(1)}|${((1 - n.y) * size.height * 0.5).toFixed(1)}`;
      if (key !== previousNose.current) {
        previousNose.current = key;
        const [x, y] = key.split("|");
        noseEl.style.setProperty("--nose-x", `${x}px`);
        noseEl.style.setProperty("--nose-y", `${y}px`);
      }
    }

    // The contrail: from the tail, back the way the plane came, up to the top
    // right, waving in the wind (stronger the further it is from the plane)
    const path = flightPath.current;
    if (!path || !size.width || !size.height) return;
    // The trail thins out down the glide path and is gone before touchdown
    const trailAlpha = 1 - THREE.MathUtils.smoothstep(t.approach, 0, LANDING.touch * 0.8);
    const trailOpacity = trailAlpha.toFixed(3);
    if (trailOpacity !== previousTrailOpacity.current) {
      previousTrailOpacity.current = trailOpacity;
      path.setAttribute("opacity", trailOpacity);
    }
    if (trailAlpha <= 0.001) return;
    const tail = parts.planePivot.localToWorld(projected.tail.set(TAIL * PLANE_SCALE, 0.05, 0)).project(camera);
    const behind = parts.planePivot.localToWorld(projected.behind.set((TAIL + 6) * PLANE_SCALE, 0.05, 0)).project(camera);
    const halfWidth = size.width / 2;
    const halfHeight = size.height / 2;
    const x0 = (tail.x + 1) * halfWidth;
    const y0 = (1 - tail.y) * halfHeight;
    // Out from behind the plane to the right, dipping a little, then rising
    let dx = (behind.x - tail.x) * halfWidth;
    let dy = (tail.y - behind.y) * halfHeight;
    const unit = Math.max(1, Math.hypot(dx, dy));
    dx = 0.25 * (dx / unit) + 0.97;
    dy = 0.25 * (dy / unit) + 0.25;
    const x3 = size.width * 1.02;
    const y3 = size.height * 0.08;
    const reach = Math.hypot(x3 - x0, y3 - y0);
    const x1 = x0 + dx * reach * 0.32;
    const y1 = y0 + dy * reach * 0.32;
    const x2 = x3 - reach * 0.45;
    const y2 = y3 + reach * 0.12;
    const points: string[] = [];
    const STEPS = lowEnd ? 20 : 40;
    for (let i = 0; i <= STEPS; i++) {
      const s = i / STEPS;
      const r = 1 - s;
      const bx = r * r * r * x0 + 3 * r * r * s * x1 + 3 * r * s * s * x2 + s * s * s * x3;
      const by = r * r * r * y0 + 3 * r * r * s * y1 + 3 * r * s * s * y2 + s * s * s * y3;
      const tx = 3 * r * r * (x1 - x0) + 6 * r * s * (x2 - x1) + 3 * s * s * (x3 - x2);
      const ty = 3 * r * r * (y1 - y0) + 6 * r * s * (y2 - y1) + 3 * s * s * (y3 - y2);
      const tl = Math.max(1e-3, Math.hypot(tx, ty));
      const wave = reach * 0.035 * Math.sin(s * Math.PI) ** 0.8 * (Math.sin(s * 9 - time * 1.6) + 0.45 * Math.sin(s * 17 - time * 2.7 + 1));
      points.push(`${(bx - (ty / tl) * wave).toFixed(1)} ${(by + (tx / tl) * wave).toFixed(1)}`);
    }
    const d = `M ${points.join(" L ")}`;
    if (d !== previousPath.current) {
      path.setAttribute("d", d);
      previousPath.current = d;
    }
  });

  return (
    <>
      <primitive object={parts.near} />
      <primitive object={parts.mark} />
      <primitive object={parts.planePivot}>
        <Airliner scale={PLANE_SCALE} gear={gear} ink={0.18} inkNow={ink} />
      </primitive>
    </>
  );
}

/** Works out the landing for this window: the runway frame from the camera
 * and the painted vanishing point (`vx`, `vy`, canvas px), and the distances
 * that make the plane start small and low over the far end, touch down a
 * fair size, and stop with its nose high enough for the journal under it */
function landingFrame(l: Landing, camera: THREE.PerspectiveCamera, W: number, H: number, vx: number, vy: number) {
  if (!W || !H) return;
  const L = LANDING;
  // Focal length in px
  const F = H / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  l.cam.copy(camera.position);
  l.along.set((vx / W) * 2 - 1, 1 - (vy / H) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
  l.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
  l.up.addScaledVector(l.along, -l.up.dot(l.along)).normalize();
  l.start = (SPAN * F) / (L.startWidth * W);
  l.touch = (SPAN * F) / (L.touchWidth * W);
  // The nose tip stands NOSE_HIGH - eye above the eye, NOSE_AHEAD in front of
  // the wheels: stop where that draws it `rise` px above the horizon
  const noseY = Math.max(H * 0.12, Math.min(H * L.noseAt, H - L.journal));
  const rise = Math.max(40, vy - noseY);
  const toHeight = ((NOSE_HIGH - L.eye) * F) / rise;
  const toWidth = (FUSELAGE * F) / (L.noseWidth * Math.min(W, L.noseOf));
  const underBar = ((NOSE_HIGH - L.eye) * F) / Math.max(40, vy - L.top);
  const nose = Math.max(underBar, Math.min(toHeight, toWidth));
  l.stop = Math.min(l.touch * 0.6, Math.max(L.closest, NOSE_AHEAD + nose));
  // The glide: the plane's middle (MAIN_WHEELS above its wheels) drawn
  // startRise of the height above the horizon where it starts
  const high = (L.startRise * H * l.start) / F + L.eye + MAIN_WHEELS[1];
  const d = l.start - l.touch;
  l.slope = (Math.max(0, high) * (d + L.flare)) / (d * d);
}

export default function FoldScene({ paused, ...brochure }: BrochureProps & { paused: boolean }) {
  return (
    <Stage
      paused={paused}
      camera={{ fov: 32, position: [...CAMERA_AT], near: 0.1, far: 200 }}
      onCreated={({ camera }) => {
        camera.lookAt(0.25, 0.2, 0);
      }}
    >
      <Suspense fallback={null}>
        <Brochure {...brochure} />
      </Suspense>
    </Stage>
  );
}
