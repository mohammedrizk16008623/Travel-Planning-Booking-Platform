"use client";

// The booking journey's one 3D stage (FLT-22, FLT-28). The home page's
// airliner flies through the sky with its roof off, shaking in the wind, a
// magenta trail behind it, clouds sliding past below and wind streaks around
// it. Pick a cabin and, inside the plane, the other classes shrink out of its
// way one after another, a little cartoonishly, while the chosen class opens
// out to as long as its rows need (seatDeck.ts: the cabin model's own seats
// laid out from the real seat map), and the camera glides down over it. When
// the seats are done the cabin folds back as it was, the camera comes back
// out and the roof closes. Then the terminal's glass wall comes up round the
// view: the page pulls back from it, the sky staying as it is, far off, and
// the plane flying on away from the glass, small over the airport, until it
// has gone. Everything moves from refs read every frame.
import { useFrame, useThree } from "@react-three/fiber";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { Suspense, useEffect, useMemo, type RefObject } from "react";
import * as THREE from "three/webgpu";

import { CLOUDS } from "@/components/home/heroClouds";
import Airliner from "@/components/scene/Airliner";
import { CABIN_SPANS, loadCabin, type TopView } from "@/components/scene/cabinCut";
import { CABIN_ZONES, CX, type CabinId } from "@/components/scene/cabinShape";
import { EXHAUST, makeFlight, type FlightOptions, type Vec3 } from "@/components/scene/flight";
import { FRAME_FOV, fitFrame } from "@/components/scene/framing";
import Ribbon from "@/components/scene/Ribbon";
import Sky from "@/components/scene/Sky";
import SkyClouds from "@/components/scene/SkyClouds";
import SkyWind, { type WindPatch } from "@/components/scene/SkyWind";
import { horizonLift } from "@/components/scene/skyLook";
import Stage from "@/components/scene/Stage";
import WindStreaks from "@/components/scene/WindStreaks";

import { makeDeck, type Deck } from "./seatDeck";
import type { JourneyLink, Scene } from "./types";

// The cabin shot is the home hero's: the camera at z 12 looking down -z on the
// fixed 16:9 frame (framing.ts), the same sky, cloud layers and wind. The
// plane flies level to the right, big, turned about the screen's horizontal
// so its open roof faces us.
const EYE = new THREE.Vector3(0, 0, 12);
const PLANE_Z = 1.5;
// The trail sweeps up from low on the left into the tail, staying in front
// of the nearest cloud layer (z -4) so no cloud cuts across it
// (moved by SHIFT and LIFT, so the plane sits centred and up in the room
// under the route header)
const SHIFT = -1.1;
// The return sits further left still (its nose comes round towards the camera,
// so its tail swings out to the right)
const BACK_SHIFT = -0.9;
const LIFT = 0.65;
const PATH: Vec3[] = [
  [-36 + SHIFT, -7 + LIFT, PLANE_Z - 3.5],
  [-22 + SHIFT, -4.4 + LIFT, PLANE_Z - 2],
  [-12.5 + SHIFT, -2.3 + LIFT, PLANE_Z - 0.6],
  [-6.2 + SHIFT, -1.6 + LIFT, PLANE_Z],
  [-2.6 + SHIFT, -1.5 + LIFT, PLANE_Z],
];
const POSE: FlightOptions = { scale: 0.215, yaw: -0.1, bank: 0, view: -0.72 };
// Model metres: the middle of the plane, and the fin's tip
const MIDDLE = new THREE.Vector3(2.4, 0, 0);
// Where the trail leaves the plane: just inside the tail cone's tip (which
// sweeps up to EXHAUST), so its end is hidden in the cone; and between the
// engines' nozzles
const TAIL_CONE = new THREE.Vector3(EXHAUST.x - 0.5, EXHAUST.y - 0.2, 0);
// The engines' exhausts (as EngineWash's nozzles), just inside them
const ENGINES = [new THREE.Vector3(0.5, -2.35, 6), new THREE.Vector3(0.5, -2.35, -6)];
const WASH_COLORS = ["#A99FD6", "#E6E2F8", "#FFFFFF", "#FFFFFF"] as const;
const washWidth = (t: number) => 0.45 + 2.6 * (1 - t) ** 0.9;
const WASH_STRENGTH = 0.85;
const FIN_TIP = new THREE.Vector3(19.6, 8.5, 0);
// Around the plane at full strength; faint up where the route, dates and
// prices are, and down by the button that carries on
const WIND: WindPatch[] = [
  { x: [0.8, 1.02], y: [0.4, 0.56], count: 5, angle: 6 },
  { x: [0.42, 0.7], y: [0.7, 0.8], count: 4, angle: 5, length: [0.08, 0.16] },
  { x: [-0.02, 0.22], y: [0.46, 0.6], count: 4, angle: 6, length: [0.1, 0.2] },
  { x: [0.02, 0.3], y: [0.76, 0.86], count: 4, angle: 5, length: [0.1, 0.18] },
  { x: [0.5, 0.98], y: [0.06, 0.34], count: 4, angle: 7, length: [0.12, 0.2], strength: 0.25 },
  { x: [-0.02, 0.45], y: [0.06, 0.36], count: 3, angle: 6, length: [0.1, 0.18], strength: 0.25 },
];
const SHAKE = 0.05;
const SHAKE_TURN = 0.01;
const trailWidth = (t: number) => 0.35 + 1.6 * (1 - t) ** 1.3;
const strandWidth = (t: number) => 0.4 + 1.2 * (1 - t) ** 1.3;

// The seat deck is looked at through a narrower lens
const FOV = 26;
const DECK_LOOK = THREE.MathUtils.degToRad(72);
const PER = 2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
const FLY_IN = 1.6;
const ROOF_AT = 0.85;
const ROOF_TIME = 1.1;
// Moves, in seconds. Into the seats: the camera glides down over the class
// while the roof comes right off across its width and the cabin folds round
// it (from `fold`). Out of them: the same backwards.
const INTO = { camera: 1.6, wide: [0, 0.5], fold: 0.25, end: 1.75 } as const;
const OUT_OF = { fold: 0, camera: [0.35, 1.6], wide: [1.2, 1.6], end: 1.65 } as const;
// The fold: each other class takes `each` seconds to shrink, starting
// `stagger` later the further it is from the chosen one, overshooting a
// little and hopping up as it goes (`hop`, a share of its height). None
// shrinks below `least` of its length. Its seats first dissolve away over
// `fade` seconds, the shrink starting `lag` seconds in, so no seat is seen
// getting smaller
const FOLD = { time: 1.25, each: 0.8, stagger: 0.1, hop: 0.2, least: 0.3, fade: 0.2, lag: 0.15 } as const;
const SPAN_START = CABIN_SPANS[0].from;
const SPAN_ALL = CABIN_SPANS[CABIN_SPANS.length - 1].to - SPAN_START;
const spanLength = (i: number) => CABIN_SPANS[i].to - CABIN_SPANS[i].from;
/** Overshoots a little before it settles */
const backOut = (t: number) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;
/** Swells a little before it goes */
/** How the cabin folds round one class: the chosen span, how long it opens
 * out to, how far the others shrink, and how far each is from it */
type FoldPlan = { chosen: number; open: number; shrink: number; rank: number[] };
const PULL = 1.1;
// Once the roof has closed and the terminal's glass is up, the plane flies on
// away from it: speeding up to its cruise over `ramp` seconds (cruise in
// world units a second, as seen at its size then), and given up on by `end`
const DRIFT = { ramp: 2.4, cruise: 1.25, end: 90 };
/** How small the plane gets as the hall pulls back from its glass, far off
 * over the airport */
const AWAY = 0.085;
/** Where the plane is carried to in the glass (shares of its width from
 * the side it flies away from, and of its height): low over the terminal's
 * roof, with the whole glass to fly across */
const SPOT = { x: 0.5, y: 0.5 };
// How far the camera itself pulls back as the hall does: the clouds, the
// wind and the plane all go smaller together, as the sky seen far off
// through the glass, the clouds coming up into it
const AWAY_ZOOM = 0.42;
// The turn between the outbound and the return (seconds)
const TURN = 1.4;

const ease = (t: number) => THREE.MathUtils.smootherstep(t, 0, 1);
const zero = { current: 0 };
const full = { current: 1 };

// The fuselage's radius (model metres), and how far a class's name stands off it (px)
const BODY_R = 2.1;
const TAG_REACH = 26;

/** The class under a point on the cabin floor, in the plane's own metres */
function cabinAt(x: number, z: number): CabinId | null {
  if (Math.abs(z) > 1.85) return null;
  const along = x + CX;
  return CABIN_ZONES.find((c) => along >= c.from && along <= c.to)?.id ?? null;
}

export default function JourneyScene({ link, host, paused }: { link: RefObject<JourneyLink>; host: RefObject<HTMLDivElement | null>; paused: boolean }) {
  return (
    <Stage paused={paused} camera={{ fov: 40, near: 0.1, far: 600, position: [0, 0, 12] }} style={{ pointerEvents: "none" }}>
      <Suspense fallback={null}>
        <Sky progress={zero} />
        <World link={link} host={host} />
      </Suspense>
    </Stage>
  );
}

type Move = {
  shown: Scene;
  /** What is happening: arriving in the shown scene, going into the seats
   * or out of them, leaving */
  phase: "arrive" | "rest" | "dive" | "close" | "pull";
  /** Seconds into the phase */
  t: number;
  /** Where to go once out of the seats */
  next: Scene | null;
  clock: number;
  still: boolean;
  yaw: number;
  /** The plane flying on away from the terminal's glass: seconds since the
   * roof closed, counted once the glass is up, or -1 */
  leaving: number;
  /** How far the hall was zoomed in on its glass when it came up */
  zoomFrom: number;
  pan: number;
  panTo: number;
  focus: string | null;
  /** Which leg's cabin the deck was built for */
  deckFor: string | null;
  /** Which side of the plane the camera looks down from (+1 or -1 along its z) */
  from: number;
  /** Screen pixels per metre along the deck (signed), for dragging it */
  pxPerM: number;
};

const deckKey = (map: JourneyLink["map"]) => (map ? `${map.leg} ${map.flightNumber} ${map.cabinClass}` : null);

/** Everything in the scene, run from the canvas's frame loop (like checkout/kioskRig.ts) */
function makeRig() {
  let camera = new THREE.PerspectiveCamera();
  let size = { width: 1, height: 1 };
  let link: RefObject<JourneyLink> = { current: null as unknown as JourneyLink };
  const top: RefObject<TopView> = { current: { open: 0, hover: null, chosen: "economy" } };

  // The plane's two poses, as Airliner would pose it at the end of each
  // path: the outbound flying right, the return flying left over the same
  // spot (its path the outbound's mirrored about the plane's middle). Both
  // share one plane, turned from one pose to the other. `outer` flies it in
  // and off and shakes it; `body` is the model's own metres, for picking
  // cabins and placing their tags.
  const outbound = makeFlight(PATH, POSE);
  const middleX = outbound.toWorld(1, MIDDLE.clone(), new THREE.Vector3()).x;
  const makeSide = (path: Vec3[], dir: 1 | -1) => {
    const flight = makeFlight(path, POSE);
    const outer = new THREE.Group();
    const body = new THREE.Group();
    flight.pose(1, body.position, body.quaternion);
    body.scale.setScalar(POSE.scale);
    const rest = { position: body.position.clone(), quaternion: body.quaternion.clone() };
    outer.add(body);
    outer.visible = false;
    return { outer, body, rest, dir };
  };
  const sides = [makeSide(PATH, 1), makeSide(PATH.map(([x, y, z]): Vec3 => [2 * middleX - x + BACK_SHIFT, y, z]), -1)];
  // The turn from the outbound pose to the return one, about the axis that
  // brings the nose round towards the camera (so the tail, and its trail,
  // swing away from it)
  const turnQ = sides[1].rest.quaternion.clone().multiply(sides[0].rest.quaternion.clone().invert()).normalize();
  if (turnQ.w < 0) turnQ.set(-turnQ.x, -turnQ.y, -turnQ.z, -turnQ.w);
  let turnAngle = 2 * Math.acos(Math.min(turnQ.w, 1));
  const turnAxis = new THREE.Vector3(turnQ.x, turnQ.y, turnQ.z).normalize();
  {
    const nose = new THREE.Vector3(-1, 0, 0).applyQuaternion(sides[0].rest.quaternion);
    const half = new THREE.Quaternion().setFromAxisAngle(turnAxis, turnAngle / 2);
    if (nose.applyQuaternion(half).z < 0) {
      turnAxis.negate();
      turnAngle = 2 * Math.PI - turnAngle;
    }
  }

  // The trails: the outbound's path, moved so it ends at a point of the plane
  // and pinned there. The pin follows that point; through the turn the trail
  // swings round about it (a little behind the plane) to trail the other way.
  // `outer` is placed at the point, `inner` takes the path back to it
  const end = new THREE.Vector3(...PATH[PATH.length - 1]);
  const pinAt = (local: THREE.Vector3) => {
    const at = outbound.toWorld(1, local.clone(), new THREE.Vector3());
    const d = at.clone().sub(end);
    const outer = new THREE.Group();
    const inner = new THREE.Group();
    inner.position.copy(at).negate();
    outer.add(inner);
    return { local: local.clone(), outer, inner, points: PATH.map(([x, y, z]): Vec3 => [x + d.x, y + d.y, z + d.z]) };
  };
  const pins = [pinAt(TAIL_CONE), pinAt(FIN_TIP), ...ENGINES.map(pinAt)];
  // The speed lines turn round about the plane's middle, later still. The
  // return pose is not the outbound's mirror image (the turn brings the nose
  // round towards the camera), so as they swing round they also tip, in the
  // screen's plane, by `tip`: from the outbound nose's mirror image onto the
  // return's nose, so they still stream along the plane
  const streaks = pinAt(MIDDLE);
  const nose0 = new THREE.Vector3(-1, 0, 0).applyQuaternion(sides[0].rest.quaternion);
  const nose1 = new THREE.Vector3(-1, 0, 0).applyQuaternion(sides[1].rest.quaternion);
  const tip = THREE.MathUtils.euclideanModulo(Math.atan2(nose1.y, nose1.x) - Math.atan2(nose0.y, -nose0.x) + Math.PI, 2 * Math.PI) - Math.PI;
  const trailFade = { current: 0 };
  const washFade = { current: 0 };
  const skyTurn = { current: 0 };
  const plane = {
    sky: new THREE.Group(),
    sides,
    pins,
    streaks,
    trailFade,
    washFade,
    streakFade: { current: 0 },
    skyTurn,
  };
  // Where it is heading (0 the outbound, 1 the return), and the same for the
  // trails and the wind, which follow it round late
  const head = { plane: 0, trails: 0, wind: 0 };
  // The one in the sky, and the change-over between them (seconds, -1 for none)
  let side = 0;
  let swap = -1;
  const body = () => sides[side].body;
  const turn = new THREE.Quaternion();
  const knock = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const zAxis = new THREE.Vector3(0, 0, 1);

  const deck: { current: Deck | null } = { current: null };
  let foldPlan: FoldPlan | null = null;
  const folded = {
    at: new Float32Array(CABIN_SPANS.length),
    scale: new Float32Array(CABIN_SPANS.length),
    tall: new Float32Array(CABIN_SPANS.length),
    size: new Float32Array(CABIN_SPANS.length),
  };
  /** Lays the cabin out `f` (0-1) of the way through the fold; returns how
   * long the chosen class is now and where its middle is */
  const layFold = (p: FoldPlan, f: number) => {
    let others = 0;
    const lengths = CABIN_SPANS.map((_, i) => {
      if (i === p.chosen) return 0;
      const since = f * FOLD.time - FOLD.stagger * p.rank[i];
      const fi = THREE.MathUtils.clamp((since - FOLD.lag) / FOLD.each, 0, 1);
      folded.size[i] = 1 - THREE.MathUtils.smoothstep(since, 0, FOLD.fade);
      const k = Math.max(1 + (p.shrink - 1) * backOut(fi), 0.15);
      folded.scale[i] = k;
      folded.tall[i] = k * (1 + FOLD.hop * Math.min(1, (1 - p.shrink) * 3) * Math.sin(Math.PI * fi));
      others += spanLength(i) * k;
      return spanLength(i) * k;
    });
    lengths[p.chosen] = SPAN_ALL - others;
    folded.scale[p.chosen] = lengths[p.chosen] / spanLength(p.chosen);
    folded.tall[p.chosen] = 1;
    folded.size[p.chosen] = 1;
    let x = SPAN_START;
    lengths.forEach((length, i) => {
      folded.at[i] = x + length / 2;
      x += length;
    });
    return { open: lengths[p.chosen], at: folded.at[p.chosen] };
  };
  // The cabin model, for its seats
  const cabin: { current: GLTF | null } = { current: null };
  loadCabin()
    .then((file) => (cabin.current = file))
    .catch(() => {});
  // The clouds part as the camera goes down to the seats
  const cloudsApart = { current: 0 };
  // ...and come up into the terminal's glass as the hall pulls back from it
  const cloudLift = { current: 0 };
  const m: { current: Move } = { current: {
    shown: "cabin",
    phase: "arrive",
    t: 0,
    next: null,
    clock: 0,
    still: false,
    yaw: NaN,
    leaving: -1,
    zoomFrom: 0,
    pan: 0,
    panTo: 0,
    focus: null,
    deckFor: null,
    from: 1,
    pxPerM: 100,
  } };

  m.current.still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Pointer: cabins from above, seats on the deck, dragging or wheeling along the deck
  let stageEl: HTMLElement | null = null;
  const listen = (el: HTMLElement) => {
    stageEl = el;
    const ray = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    const inverse = new THREE.Matrix4();
    const at = (e: PointerEvent | WheelEvent) => {
      const r = el.getBoundingClientRect();
      pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    };
    const cabinUnder = (e: PointerEvent) => {
      at(e);
      ray.setFromCamera(pointer, camera);
      if (swap >= 0) return null;
      body().updateWorldMatrix(true, false);
      inverse.copy(body().matrixWorld).invert();
      ray.ray.applyMatrix4(inverse);
      if (!ray.ray.intersectPlane(floor, hit)) return null;
      const id = cabinAt(hit.x, hit.z);
      return id && link.current.offered.includes(id) ? id : null;
    };
    const seatUnder = (e: PointerEvent) => {
      if (!deck.current) return null;
      at(e);
      return deck.current.pick(pointer, camera);
    };
    const live = (scene: Scene) => m.current.shown === scene && m.current.phase === "rest";
    let drag: { x: number; pan: number; moved: boolean } | null = null;

    const down = (e: PointerEvent) => {
      if (live("seats")) drag = { x: e.clientX, pan: m.current.panTo, moved: false };
    };
    const move = (e: PointerEvent) => {
      const l = link.current;
      if (drag) {
        const dx = e.clientX - drag.x;
        if (Math.abs(dx) > 6) drag.moved = true;
        if (drag.moved) {
          m.current.panTo = drag.pan - dx / m.current.pxPerM;
          el.style.cursor = "grabbing";
          return;
        }
      }
      if (e.pointerType === "touch") return;
      if (live("cabin")) {
        const id = cabinUnder(e);
        el.style.cursor = id ? "pointer" : "";
        if (id !== l.hover) l.onHover(id);
      } else if (live("seats")) {
        const seat = seatUnder(e);
        const free = seat && l.seatShow(seat) !== "taken" ? seat : null;
        el.style.cursor = free ? "pointer" : "grab";
        l.onSeatHover(free);
      } else el.style.cursor = "";
    };
    const leave = () => {
      el.style.cursor = "";
      drag = null;
      if (link.current.hover) link.current.onHover(null);
      link.current.onSeatHover(null);
    };
    const up = (e: PointerEvent) => {
      const l = link.current;
      const dragged = drag?.moved;
      drag = null;
      if (dragged) return;
      if (live("cabin")) {
        const id = cabinUnder(e);
        if (id) l.onPick(id);
      } else if (live("seats")) {
        const seat = seatUnder(e);
        if (seat && l.seatShow(seat) !== "taken") l.onSeat(seat);
      }
    };
    const wheel = (e: WheelEvent) => {
      if (!live("seats") || !deck.current) return;
      e.preventDefault();
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      // Down (or right) walks on towards the back rows, whichever way the plane faces
      m.current.panTo += delta / Math.abs(m.current.pxPerM);
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("pointerup", up);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("wheel", wheel);
    };
  };

  const v = new THREE.Vector3();
  const axisA = new THREE.Vector3();
  const axisB = new THREE.Vector3();
  const shot = { wide: new THREE.Vector3(), wideAt: new THREE.Vector3(), zone: new THREE.Vector3(), zoneAt: new THREE.Vector3(), pos: new THREE.Vector3(), at: new THREE.Vector3() };
  const lens = (fov: number) => {
    if (Math.abs(camera.fov - fov) < 1e-4) return;
    camera.fov = fov;
    camera.updateProjectionMatrix();
  };

  // The plane flying off as the hall pulls back from its glass: where its
  // middle was when the glass came up, how far it has flown on since (world
  // units), and whether it has gone from the window
  const away = { from: null as THREE.Vector3 | null, onward: 0, out: false };
  const spot = new THREE.Vector3();
  const mid = new THREE.Vector3();
  /** How far the hall has pulled back from its glass, 0..1 (1 straight
   * away when it came up without the pull, after a reload) */
  const pulled = () => {
    const s = m.current;
    // (The hall's own zoom: the picture in it comes a little closer later)
    const el = link.current.windowEl?.closest<HTMLElement>(".terminal-hall");
    if (!el || !el.offsetWidth) return 0;
    const zoom = Math.max(el.getBoundingClientRect().width / el.offsetWidth, 1);
    if (!s.zoomFrom) s.zoomFrom = zoom;
    const from = s.zoomFrom;
    const done = from > 1.001 ? THREE.MathUtils.clamp((from - zoom) / (from - 1), 0, 1) : 1;
    return THREE.MathUtils.smootherstep(done, 0, 1);
  };
  /** The plane's SPOT in the glass, in the world at the depth of `at` */
  const spotAt = (at: THREE.Vector3, dir: number, W: number, H: number) => {
    const el = link.current.windowEl;
    if (!el || !stageEl) return spot.copy(at);
    const r = el.getBoundingClientRect();
    const c = stageEl.getBoundingClientRect();
    const x = r.left - c.left + r.width * (dir > 0 ? SPOT.x : 1 - SPOT.x);
    const y = r.top - c.top + r.height * Number(el.dataset.spot ?? SPOT.y);
    const z = v.copy(at).project(camera).z;
    return spot.set((x / W) * 2 - 1, 1 - (y / H) * 2, z).unproject(camera);
  };

  const frame = (delta: number) => {
    const dt = Math.min(delta, 0.1);
    const s = m.current;
    const l = link.current;
    // (A frame can come before the page has handed the scene its link)
    if (!l) return;
    s.clock += dt;
    s.t += dt;
    const t = s.still ? 10 : s.clock;
    const W = size.width;
    const H = size.height;
    const aspect = W / H;

    const key = deckKey(l.map);
    const wantSide = l.facing > 0 ? 0 : 1;
    // The seats are out (or on their way): the plane holds its pose
    const deckOut = s.shown === "seats";

    // Where the page wants to be; a change starts a move
    if (s.phase === "rest" || s.phase === "arrive") {
      if (s.shown === "seats") {
        if (l.scene !== "seats" || key !== s.deckFor) {
          s.phase = "close";
          s.next = l.scene;
          s.t = 0;
        }
      } else if (l.scene === "seats") {
        // Into the seats once the map and the cabin model are in and the
        // plane faces the leg's way
        if (l.map && cabin.current && swap < 0 && wantSide === side) {
          deck.current?.dispose();
          const chosen = Math.max(0, CABIN_SPANS.findIndex((span) => span.id === l.chosen));
          const built = spanLength(chosen);
          const room = SPAN_ALL - (SPAN_ALL - built) * FOLD.least;
          deck.current = makeDeck(l.map, cabin.current, room);
          const open = THREE.MathUtils.clamp(deck.current.length + 0.3, built, room);
          foldPlan = {
            chosen,
            open,
            shrink: (SPAN_ALL - open) / (SPAN_ALL - built),
            rank: CABIN_SPANS.map((_, i) => Math.max(Math.abs(i - chosen) - 1, 0)),
          };
          sides[side].body.add(deck.current.root);
          s.deckFor = key;
          s.focus = null;
          s.pan = 0;
          s.panTo = deck.current.middle - deck.current.length / 2;
          // Down from the side of the plane the camera is on now
          v.copy(camera.position);
          sides[side].body.worldToLocal(v);
          s.from = v.z >= 0 ? 1 : -1;
          s.shown = "seats";
          s.phase = "dive";
          s.t = 0;
          // Straight in after a reload: the plane is already in place, not flying in
          s.clock = Math.max(s.clock, FLY_IN);
        }
      } else if (l.scene === "away" && s.shown === "cabin") {
        s.shown = "away";
        s.leaving = -1;
        s.phase = "pull";
        s.t = 0;
      } else if (l.scene !== s.shown) {
        // Back after leaving: fly in again
        s.shown = l.scene === "away" ? "away" : "cabin";
        s.leaving = -1;
        s.zoomFrom = 0;
        away.out = false;
        s.clock = 0;
        s.phase = "arrive";
        s.t = 0;
      }
    }

    // The plane: flies in from behind its trail and shakes in the wind like
    // the hero's. For the return flight it turns round where it is (the
    // outbound's trails left behind to fade); at the end it flies off for good.
    if (!deckOut && wantSide !== side) {
      if (s.still) swap = -1;
      // (Turning back mid-turn starts from where it has got to)
      else swap = swap >= 0 ? Math.max(TURN - swap, 0) : 0;
      side = wantSide;
    }
    const arrive = s.still ? 1 : THREE.MathUtils.smootherstep(t, 0, FLY_IN);
    const off = -(1 - arrive) * 26;
    const cur = sides[side];
    const from = sides[1 - side];
    if (swap >= 0) {
      swap += dt;
      const k = Math.min(swap / TURN, 1);
      const e = THREE.MathUtils.smootherstep(k, 0, 1);
      cur.body.position.lerpVectors(from.rest.position, cur.rest.position, e);
      // A little lift through the turn
      cur.body.position.y += Math.sin(Math.PI * k) * 0.35;
      cur.body.quaternion
        .setFromAxisAngle(turnAxis, (side === 1 ? 1 : -1) * turnAngle * e)
        .multiply(from.rest.quaternion);
      head.plane = side === 1 ? e : 1 - e;
      if (k >= 1) swap = -1;
    } else {
      cur.body.position.copy(cur.rest.position);
      cur.body.quaternion.copy(cur.rest.quaternion);
      head.plane = side;
    }
    head.trails = s.still ? head.plane : THREE.MathUtils.damp(head.trails, head.plane, 4.5, dt);
    head.wind = s.still ? head.plane : THREE.MathUtils.damp(head.wind, head.plane, 1.8, dt);
    skyTurn.current = head.wind;
    const dir = cur.dir;
    const fit = Math.min(1, aspect / 1.45);
    const o = cur.outer;
    sides.forEach((p) => (p.outer.visible = p === cur && !away.out));
    // The trails stay with the plane until it leaves for good, then stay
    // behind and fade; the speed lines come in once it has come in
    const here = s.leaving < 0;
    const fadeTo = (r: { current: number }, to: number, rate: number) =>
      (r.current = s.still ? to : THREE.MathUtils.damp(r.current, to, rate, dt));
    fadeTo(trailFade, here ? 1 : 0, here ? 5 : 2.2);
    washFade.current = trailFade.current * WASH_STRENGTH;
    fadeTo(plane.streakFade, here && t > FLY_IN * 0.4 ? 1 : 0, here ? 1.6 : 3.5);
    pins.forEach((p) => (p.outer.visible = trailFade.current > 0.005));
    streaks.outer.visible = plane.streakFade.current > 0.005;
    o.scale.setScalar(fit);
    o.position.set(dir * off, 0, 0);
    o.quaternion.identity();
    // How far the hall has pulled back from its glass, on the kiosk step
    const back = s.shown === "away" ? pulled() : 0;
    // How big the plane is now, against its size in flight
    let small = 1;
    if (s.leaving >= 0 && !away.out) {
      // Waiting for the glass to come up; then, as the hall pulls back, off
      // into the distance to its SPOT, flying on along its nose
      if (l.windowEl) s.leaving += dt;
      const e = back;
      // (Against the camera's own pull back, AWAY in the end)
      small = THREE.MathUtils.lerp(1, AWAY / AWAY_ZOOM, e);
      o.scale.setScalar(fit * small);
      o.updateMatrixWorld(true);
      cur.body.localToWorld(mid.copy(MIDDLE));
      away.from ??= mid.clone();
      const speed = DRIFT.cruise * Math.min(s.leaving / DRIFT.ramp, 1);
      away.onward += speed * dt * Math.max(small, (AWAY * 4) / AWAY_ZOOM);
      // (spotAt uses v, so the heading comes after it)
      const target = spotAt(away.from, dir, W, H);
      v.set(-1, 0, 0).applyQuaternion(cur.rest.quaternion).setZ(0).normalize();
      if (Math.sign(v.x) !== dir) v.set(dir, 0, 0);
      spot.lerpVectors(away.from, target, e).addScaledVector(v, away.onward);
      o.position.add(spot.sub(mid));
      // Gone once past the far side of the stage, or given up on
      o.updateMatrixWorld(true);
      cur.body.localToWorld(mid.copy(MIDDLE)).project(camera);
      if ((e > 0.99 && mid.x * dir > 1.15) || s.leaving > DRIFT.end) {
        away.out = true;
      }
    }
    if (!s.still) {
      o.position.x += small * SHAKE * 0.4 * (Math.sin(t * 1.1 + 1.3) * 0.7 + Math.sin(t * 5.3) * 0.3);
      o.position.y += small * SHAKE * (Math.sin(t * 1.7) * 0.55 + Math.sin(t * 4.1 + 0.7) * 0.3 + Math.sin(t * 9.7 + 2) * 0.15);
      axis.set(Math.sin(t * 0.9), 0.3 * Math.sin(t * 1.3 + 2), 1).normalize();
      o.quaternion.premultiply(knock.setFromAxisAngle(axis, SHAKE_TURN * (Math.sin(t * 2.3 + 0.4) * 0.6 + Math.sin(t * 6.1) * 0.4)));
    }
    o.updateMatrixWorld(true);
    // Pin the trails to the plane (until it leaves), swung round to where
    // they are heading and swaying gently up and down
    const pin = (p: (typeof pins)[number], heading: number, sway: number) => {
      if (here) cur.body.localToWorld(p.outer.position.copy(p.local));
      p.outer.scale.setScalar(fit);
      p.outer.quaternion
        .setFromAxisAngle(yAxis, -Math.PI * heading)
        .multiply(knock.setFromAxisAngle(zAxis, s.still ? 0 : sway));
    };
    const wide = here ? 0 : 1 - trailFade.current;
    pins.forEach((p, i) =>
      pin(p, head.trails, (0.008 + 0.06 * wide) * Math.sin(t * 1.5 + i * 0.4) + (0.004 + 0.02 * wide) * Math.sin(t * 3.7 + 1)),
    );
    pin(streaks, head.wind, 0);
    streaks.outer.quaternion.premultiply(knock.setFromAxisAngle(zAxis, tip * head.wind));

    // Shots: the hero's frame, or looking down over the seats from the side
    // of the plane the camera was on
    camera.zoom = THREE.MathUtils.lerp(1, AWAY_ZOOM, back);
    fitFrame(camera, aspect);
    horizonLift.value = 0;
    const frameFov = camera.fov;
    shot.wide.copy(EYE);
    shot.wideAt.set(0, 0, 0);
    const body = cur.body;
    body.updateWorldMatrix(true, false);
    // How far above the seats the camera sits to show the plane's width (the
    // plane's own metres)
    let deckDist = 10;
    // Rows longer than the class could open out to scroll through it
    let scroll = 0;
    if (deck.current) {
      const d = deck.current;
      deckDist = (d.across * 2 * 1.5) / PER;
      // Panned along the rows, never past either end
      const free = Math.max(W - l.inset, W * 0.45);
      const seen = deckDist * PER * (free / H);
      const half = Math.max(0, d.length / 2 - seen / 2 + 0.6);
      if (s.phase === "rest") {
        // Keep the seat being decided in view
        if (l.focus !== s.focus) {
          s.focus = l.focus;
          const at = l.focus ? d.at(l.focus) : null;
          if (at) s.panTo = at.x;
        }
        s.panTo = THREE.MathUtils.clamp(s.panTo, d.middle - half, d.middle + half);
        s.pan = s.still ? s.panTo : THREE.MathUtils.damp(s.pan, s.panTo, 6, dt);
      } else if (s.phase === "dive") s.panTo = THREE.MathUtils.clamp(s.panTo, d.middle - half, d.middle + half);
      d.show(l.seatShow);
      d.step(dt);
    }

    let roof = s.still ? 1 : THREE.MathUtils.smootherstep(t, FLY_IN * ROOF_AT, FLY_IN * ROOF_AT + ROOF_TIME);
    const pos = shot.pos;
    const at = shot.at;
    const cut = s.still ? 0.01 : 1;
    const span = (x: number, [a, b]: readonly [number, number]) => THREE.MathUtils.smootherstep(x, a * cut, b * cut);
    // 0 the hero's shot, 1 over the seats; and the roof right off
    let k = 0;
    let roofWide = 0;
    // How far through the fold the cabin is
    let fold = 0;

    switch (s.phase) {
      case "arrive":
      case "rest": {
        if (s.shown === "seats" && deck.current) {
          roof = 1;
          k = 1;
          roofWide = 1;
          fold = 1;
        } else if (s.shown === "away") roof = 0;
        if (s.phase === "arrive" && s.shown === "cabin" && t > FLY_IN * ROOF_AT + ROOF_TIME) {
          s.phase = "rest";
          l.onArrived("cabin");
        }
        break;
      }
      case "dive": {
        // (The roof is already off, unless this is straight after a reload)
        roof = Math.max(roof, ease(Math.min(s.t / (0.6 * cut), 1)));
        k = ease(Math.min(s.t / (INTO.camera * cut), 1));
        roofWide = span(s.t, INTO.wide);
        fold = THREE.MathUtils.clamp((s.t - INTO.fold * cut) / (FOLD.time * cut), 0, 1);
        s.pan = THREE.MathUtils.lerp(0, s.panTo, ease(fold));
        if (s.t >= INTO.end * cut) {
          s.phase = "rest";
          l.onArrived("seats");
        }
        break;
      }
      case "close": {
        k = 1 - ease(THREE.MathUtils.clamp((s.t - OUT_OF.camera[0] * cut) / ((OUT_OF.camera[1] - OUT_OF.camera[0]) * cut), 0, 1));
        roofWide = 1 - span(s.t, OUT_OF.wide);
        fold = 1 - THREE.MathUtils.clamp((s.t - OUT_OF.fold * cut) / (FOLD.time * cut), 0, 1);
        s.pan = THREE.MathUtils.lerp(0, s.panTo, ease(fold));
        if (s.t >= OUT_OF.end * cut) {
          deck.current?.dispose();
          deck.current = null;
          foldPlan = null;
          s.deckFor = null;
          s.shown = "cabin";
          const next = s.next ?? "cabin";
          s.t = 0;
          k = 0;
          if (next === "away") {
            s.shown = "away";
            s.leaving = -1;
            s.phase = "pull";
          } else {
            // (Into the seats again, for the other leg, once the plane has turned)
            s.phase = "rest";
            if (next === "cabin") l.onArrived("cabin");
          }
        }
        break;
      }
      case "pull": {
        // The roof closing; then the page puts the terminal's wall up
        // round the view, and the plane flies on past its window
        roof = 1 - ease(Math.min(s.t / (PULL * cut), 1));
        if (s.t >= PULL * cut) {
          s.leaving = 0;
          s.zoomFrom = 0;
          away.from = null;
          away.onward = 0;
          away.out = s.still;
          s.phase = "rest";
          l.onArrived("away");
        }
        break;
      }
    }
    if (s.shown === "away" && s.phase === "rest") roof = 0;

    // The cabin folded round the chosen class, and its rows in the room it has
    const d = deck.current;
    let foldOn = false;
    if (d && foldPlan) {
      const now = layFold(foldPlan, fold);
      foldOn = fold > 0;
      const over = Math.max(0, (d.length - now.open) / 2);
      scroll = THREE.MathUtils.clamp(s.pan, -over, over);
      d.root.position.x = now.at - scroll;
      d.set(now.open, scroll, THREE.MathUtils.smootherstep(fold, 0, 0.7));
    }

    // The camera: from the hero's shot down over the seats, the clouds
    // parting out of its way, the view sliding clear of the page's panel
    if (d && k > 0) {
      shot.zoneAt.set(d.root.position.x + s.pan, d.root.position.y + 0.35, 0);
      shot.zone.set(0, deckDist * Math.sin(DECK_LOOK), s.from * deckDist * Math.cos(DECK_LOOK)).add(shot.zoneAt);
      body.localToWorld(shot.zoneAt);
      body.localToWorld(shot.zone);
      pos.lerpVectors(shot.wide, shot.zone, k);
      at.lerpVectors(shot.wideAt, shot.zoneAt, k);
      body.getWorldQuaternion(turn);
      camera.up.set(0, 1, 0).lerp(v.set(0, 1, 0).applyQuaternion(turn), k).normalize();
    } else {
      pos.copy(shot.wide);
      at.copy(shot.wideAt);
      camera.up.set(0, 1, 0);
    }
    cloudsApart.current = THREE.MathUtils.smoothstep(k, 0, 0.55);
    plane.sky.visible = cloudsApart.current < 0.999;
    lens(THREE.MathUtils.lerp(frameFov, FOV, k));
    camera.position.copy(pos);
    camera.lookAt(at);
    const inset = l.inset * k;
    if (inset > 0.5) camera.setViewOffset(W, H, inset / 2, 0, W, H);
    else camera.clearViewOffset();
    camera.updateMatrixWorld();
    // The clouds' band brought up to the middle of the glass's pane (in
    // frame heights, as SkyClouds places them)
    cloudLift.current = 0;
    const pane = back > 0 ? l.windowEl : null;
    if (pane && stageEl) {
      const r = pane.getBoundingClientRect();
      const ndc = 1 - ((r.top + r.height / 2 - stageEl.getBoundingClientRect().top) / H) * 2;
      const tall = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / (2 * Math.tan(THREE.MathUtils.degToRad(FRAME_FOV / 2)) * camera.zoom);
      cloudLift.current = back * ndc * tall;
    }
    if (d) {
      // Pixels per metre along the rows, for dragging them
      v.set(d.root.position.x + s.pan, d.root.position.y, 0);
      body.localToWorld(v).project(camera);
      const x0 = v.x;
      v.set(d.root.position.x + s.pan + 1, d.root.position.y, 0);
      body.localToWorld(v).project(camera);
      const px = ((v.x - x0) / 2) * W;
      if (Math.abs(px) > 1) s.pxPerM = px;
    }

    Object.assign(top.current, {
      open: roof,
      hover: s.shown === "cabin" ? l.hover : null,
      chosen: l.chosen,
      lifted: d ? d.zone : null,
      wide: roofWide,
      fold: foldOn ? folded : null,
      // Looking across the seats, the outline's near side drops to the floor
      low: roofWide,
    });

    // Class names by their cabins, just off the fuselage, one side then the
    // other along the plane: a short line from the hull's edge to each
    cur.body.updateWorldMatrix(true, false);
    axisA.set(-CX + 4, 0, 0).applyMatrix4(cur.body.matrixWorld).project(camera);
    axisB.set(-CX + 26, 0, 0).applyMatrix4(cur.body.matrixWorld).project(camera);
    const ax = (axisB.x - axisA.x) * W;
    const ay = (axisA.y - axisB.y) * H;
    const len = Math.hypot(ax, ay) || 1;
    // Screen normal to the fuselage, pointing down the screen
    let [nx, ny] = [-ay / len, ax / len];
    if (ny < 0) [nx, ny] = [-nx, -ny];
    const tagsOn = s.shown === "cabin" && swap < 0 && (s.phase === "rest" || s.phase === "arrive") ? THREE.MathUtils.smoothstep(roof, 0.6, 1) : 0;
    let j = 0;
    CABIN_ZONES.forEach((z) => {
      const el = l.labels[z.id];
      if (!el) return;
      const sign = j++ % 2 ? -1 : 1;
      const mid = (z.from + z.to) / 2 - CX;
      v.set(mid, -0.4, 0).applyMatrix4(cur.body.matrixWorld).project(camera);
      const x = ((v.x + 1) / 2) * W;
      const y = ((1 - v.y) / 2) * H;
      // How far the hull reaches from the axis on that side of the screen
      let edge = 0;
      for (const [py, pz] of [[BODY_R, 0], [-BODY_R, 0], [0, BODY_R], [0, -BODY_R]]) {
        axisA.set(mid, py, pz).applyMatrix4(cur.body.matrixWorld).project(camera);
        edge = Math.max(edge, sign * (((axisA.x + 1) / 2) * W - x) * nx + sign * (((1 - axisA.y) / 2) * H - y) * ny);
      }
      const [ex, ey] = [x + nx * sign * edge, y + ny * sign * edge];
      const reach = TAG_REACH + (sign < 0 ? 6 : 0);
      el.style.setProperty("--ax", `${ex}px`);
      el.style.setProperty("--ay", `${ey}px`);
      el.style.setProperty("--lx", `${ex + nx * sign * reach}px`);
      el.style.setProperty("--ly", `${ey + ny * sign * reach}px`);
      el.style.setProperty("--len", `${reach}px`);
      el.style.setProperty("--ang", `${Math.atan2(ny * sign, nx * sign)}rad`);
      el.dataset.side = sign > 0 ? "below" : "above";
      el.style.opacity = String(tagsOn);
      el.style.visibility = tagsOn > 0.01 ? "visible" : "hidden";
    });

    // Row numbers over the aisle, once the rows are out
    const rowsOn = s.shown === "seats" && d ? THREE.MathUtils.smoothstep(fold, 0.6, 1) * k : 0;
    for (const [row, el] of l.rowEls) {
      const r = rowsOn > 0.01 && d ? d.rows.find((x) => x.row === row) : null;
      if (!r || !d) {
        el.style.visibility = "hidden";
        continue;
      }
      v.set(d.root.position.x + r.x, d.root.position.y + 0.05, 0);
      body.localToWorld(v).project(camera);
      const x = ((v.x + 1) / 2) * W;
      const y = ((1 - v.y) / 2) * H;
      const on = rowsOn * Math.min(r.on(), 1);
      const inside = v.z < 1 && x > -40 && x < W - l.inset + 20 && on > 0.01;
      el.style.visibility = inside ? "visible" : "hidden";
      el.style.opacity = String(on);
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    }
  };

  return {
    top,
    plane,
    cloudsApart,
    cloudLift,
    attach(to: RefObject<JourneyLink>) {
      link = to;
      top.current.chosen = to.current.chosen;
    },
    listen,
    frame(delta: number, cam: THREE.PerspectiveCamera, now: { width: number; height: number }) {
      camera = cam;
      size = now;
      frame(delta);
    },
    dispose() {
      deck.current?.dispose();
    },
  };
}

function World({ link, host }: { link: RefObject<JourneyLink>; host: RefObject<HTMLDivElement | null> }) {
  const camera = useThree((s) => s.camera) as unknown as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const rig = useMemo(() => makeRig(), []);

  useEffect(() => {
    rig.attach(link);
    const el = host.current;
    const stop = el ? rig.listen(el) : undefined;
    return () => {
      stop?.();
      rig.dispose();
    };
  }, [rig, link, host]);

  useFrame((_, delta) => rig.frame(delta, camera, size));

  return (
    <>
      <primitive object={rig.plane.sky}>
        <SkyClouds progress={zero} layers={CLOUDS} part={rig.cloudsApart} lift={rig.cloudLift} />
        <SkyWind patches={WIND} turn={rig.plane.skyTurn} />
      </primitive>
      <primitive object={rig.plane.streaks.outer}>
        <primitive object={rig.plane.streaks.inner}>
          <WindStreaks points={PATH} progress={full} count={26} spread={4.4} strength={rig.plane.streakFade} {...POSE} />
        </primitive>
      </primitive>
      {rig.plane.pins.map((p, i) => (
        <primitive key={i} object={p.outer}>
          <primitive object={p.inner}>
            {i === 0 ? (
              <Ribbon points={p.points} width={0.3} widthAt={trailWidth} facing="camera" reveal={full} hold={0.9} fade={2} order={2} strength={rig.plane.trailFade} alive />
            ) : i === 1 ? (
              <Ribbon points={p.points} width={0.07} widthAt={strandWidth} facing="camera" reveal={full} hold={0.6} fade={1.2} order={2} strength={rig.plane.trailFade} alive />
            ) : (
              <Ribbon points={p.points} width={0.16} widthAt={washWidth} facing="camera" reveal={full} hold={0.1} fade={0.5} order={1} strength={rig.plane.washFade} colors={WASH_COLORS} alive />
            )}
          </primitive>
        </primitive>
      ))}
      {rig.plane.sides.map((p) => (
        <primitive key={p.dir} object={p.outer}>
          <primitive object={p.body}>
            <Airliner scale={1} cutaway="top" topView={rig.top} gear={zero} ink={0.07} />
          </primitive>
        </primitive>
      ))}
    </>
  );
}
