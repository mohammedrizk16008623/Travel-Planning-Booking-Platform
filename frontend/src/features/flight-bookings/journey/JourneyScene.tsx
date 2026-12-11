"use client";

// The booking journey's one 3D stage (FLT-22, FLT-28). The home page's
// airliner flies through the sky with its roof off, shaking in the wind, a
// magenta trail behind it, clouds sliding past below and wind streaks around
// it. Pick a cabin and the camera dives through the roof into it; a cream
// iris covers the cut to the seat deck (seatDeck.ts), built from the real
// seat map. When the seats are done the camera comes back out, the roof
// closes and the plane flies off, leaving the sky behind the terminal window
// where the kiosk stands. Everything moves from refs read every frame.
import { useFrame, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, type RefObject } from "react";
import * as THREE from "three/webgpu";

import { CLOUDS } from "@/components/home/heroClouds";
import Airliner from "@/components/scene/Airliner";
import type { TopView } from "@/components/scene/cabinCut";
import { CABIN_ZONES, CX, type CabinId } from "@/components/scene/cabinShape";
import { EXHAUST, makeFlight, type FlightOptions, type Vec3 } from "@/components/scene/flight";
import { fitFrame, frameFit } from "@/components/scene/framing";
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
const PATH: Vec3[] = [
  [-36, -7, PLANE_Z - 3.5],
  [-22, -4.4, PLANE_Z - 2],
  [-12.5, -2.3, PLANE_Z - 0.6],
  [-6.2, -1.6, PLANE_Z],
  [-2.6, -1.5, PLANE_Z],
];
const POSE: FlightOptions = { scale: 0.185, yaw: -0.1, bank: 0, view: -0.72 };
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
const WIND: WindPatch[] = [
  { x: [0.78, 1.02], y: [0.2, 0.4], count: 6, angle: 6 },
  { x: [0.5, 0.78], y: [0.62, 0.72], count: 4, angle: 5, length: [0.08, 0.16] },
  { x: [0.55, 0.98], y: [0.08, 0.18], count: 5, angle: 7, length: [0.12, 0.22] },
  { x: [-0.02, 0.26], y: [0.26, 0.44], count: 5, angle: 6, length: [0.1, 0.2] },
  { x: [0.02, 0.3], y: [0.72, 0.82], count: 4, angle: 5, length: [0.1, 0.18] },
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
// Cuts and moves, in seconds
const DIVE = 1.1;
const CLOSE = 0.32;
const OPEN = 0.5;
const SETTLE = 1.0;
const PULL = 1.1;
const LEAVE = 2.4;
// The turn between the outbound and the return (seconds)
const TURN = 1.4;

const ease = (t: number) => THREE.MathUtils.smootherstep(t, 0, 1);
const zero = { current: 0 };
const full = { current: 1 };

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
  /** What is happening: arriving in the shown scene, diving, cutting, leaving */
  phase: "arrive" | "rest" | "dive" | "close" | "open" | "pull";
  /** Seconds into the phase */
  t: number;
  /** Where the next cut goes */
  next: Scene | null;
  clock: number;
  still: boolean;
  yaw: number;
  /** The plane flying off: seconds since it started, or -1 */
  leaving: number;
  pan: number;
  panTo: number;
  focus: string | null;
  deckFor: JourneyLink["map"];
};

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
  const sides = [makeSide(PATH, 1), makeSide(PATH.map(([x, y, z]): Vec3 => [2 * middleX - x, y, z]), -1)];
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
  // The speed lines turn round about the plane's middle, later still
  const streaks = pinAt(MIDDLE);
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
  const deckRoot = new THREE.Group();
  deckRoot.visible = false;
  const m: { current: Move } = { current: {
    shown: "cabin",
    phase: "arrive",
    t: 0,
    next: null,
    clock: 0,
    still: false,
    yaw: NaN,
    leaving: -1,
    pan: 0,
    panTo: 0,
    focus: null,
    deckFor: null,
  } };

  m.current.still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Pointer: cabins from above, seats on the deck, dragging or wheeling along the deck
  const listen = (el: HTMLElement) => {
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
    const metresPerPixel = () => {
      const d = camera.position.distanceTo(new THREE.Vector3(m.current.pan, 0, 0));
      return (d * PER) / size.height;
    };

    const down = (e: PointerEvent) => {
      if (live("seats")) drag = { x: e.clientX, pan: m.current.panTo, moved: false };
    };
    const move = (e: PointerEvent) => {
      const l = link.current;
      if (drag) {
        const dx = e.clientX - drag.x;
        if (Math.abs(dx) > 6) drag.moved = true;
        if (drag.moved) {
          m.current.panTo = drag.pan - dx * metresPerPixel() * l.facing;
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
      m.current.panTo -= delta * metresPerPixel() * link.current.facing;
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

  const frame = (delta: number) => {
    const dt = Math.min(delta, 0.1);
    const s = m.current;
    const l = link.current;
    s.clock += dt;
    s.t += dt;
    const t = s.still ? 10 : s.clock;
    const W = size.width;
    const H = size.height;
    const aspect = W / H;

    // A deck for the seat map, built while it is out of sight
    const buildDeck = () => {
      if (s.deckFor === l.map) return;
      deck.current?.dispose();
      deckRoot.clear();
      deck.current = l.map ? makeDeck(l.map) : null;
      if (deck.current) deckRoot.add(deck.current.root);
      s.deckFor = l.map;
      s.focus = null;
      if (deck.current) {
        // Start at the nose end
        s.pan = s.panTo = deck.current.length;
      }
    };

    // Where the page wants to be; a change starts a move
    if (s.phase === "rest" || s.phase === "arrive") {
      if (l.scene !== s.shown) {
        if (s.shown === "cabin" && l.scene === "seats") s.phase = "dive";
        else s.phase = "close";
        s.next = l.scene;
        s.t = 0;
      } else if (s.shown === "seats" && l.map !== s.deckFor) {
        s.phase = "close";
        s.next = "seats";
        s.t = 0;
      }
    }

    // The plane: flies in from behind its trail and shakes in the wind like
    // the hero's. For the return flight it turns round where it is (the
    // outbound's trails left behind to fade); at the end it flies off for good.
    const wantSide = l.facing > 0 ? 0 : 1;
    if (s.still || s.shown === "seats") {
      side = wantSide;
      swap = -1;
    } else if (wantSide !== side) {
      // (Turning back mid-turn starts from where it has got to)
      swap = swap >= 0 ? Math.max(TURN - swap, 0) : 0;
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
    const flying = s.shown !== "seats";
    sides.forEach((p) => (p.outer.visible = p === cur && flying && !(s.leaving >= LEAVE)));
    // The trails stay with the plane until it leaves for good, then stay
    // behind and fade; the speed lines come in once it has come in
    const here = s.leaving < 0;
    const fadeTo = (r: { current: number }, to: number, rate: number) =>
      (r.current = s.still ? to : THREE.MathUtils.damp(r.current, to, rate, dt));
    fadeTo(trailFade, here ? 1 : 0, here ? 5 : 2.2);
    washFade.current = trailFade.current * WASH_STRENGTH;
    fadeTo(plane.streakFade, here && t > FLY_IN * 0.4 ? 1 : 0, here ? 1.6 : 3.5);
    pins.forEach((p) => (p.outer.visible = flying && trailFade.current > 0.005));
    streaks.outer.visible = flying && plane.streakFade.current > 0.005;
    o.scale.setScalar(fit);
    o.position.set(dir * off, 0, 0);
    o.quaternion.identity();
    if (s.leaving >= 0) {
      s.leaving += dt;
      const k = s.leaving / LEAVE;
      o.position.x += dir * 40 * k * k;
      o.position.y += 5 * k * k;
    }
    if (!s.still) {
      o.position.x += SHAKE * 0.4 * (Math.sin(t * 1.1 + 1.3) * 0.7 + Math.sin(t * 5.3) * 0.3);
      o.position.y += SHAKE * (Math.sin(t * 1.7) * 0.55 + Math.sin(t * 4.1 + 0.7) * 0.3 + Math.sin(t * 9.7 + 2) * 0.15);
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

    // Shots: the hero's frame, or close over the chosen cabin's open roof
    const frameFov = frameFit(aspect).fov;
    shot.wide.copy(EYE);
    shot.wideAt.set(0, 0, 0);
    const zone = CABIN_ZONES.find((z) => z.id === l.chosen) ?? CABIN_ZONES[3];
    shot.zoneAt.set((zone.from + zone.to) / 2 - CX, 0.4, 0).applyMatrix4(cur.body.matrixWorld);
    cur.body.getWorldQuaternion(turn);
    const per = 2 * Math.tan(THREE.MathUtils.degToRad(frameFov / 2));
    const closeBy = (Math.max(((zone.to - zone.from) * 1.3) / aspect, 4.4) * POSE.scale * fit) / per;
    shot.zone.copy(shot.zoneAt).addScaledVector(v.set(0, 1, 0).applyQuaternion(turn), closeBy);

    // The deck: across the window, panned along its rows
    const d = deck.current;
    let deckDist = 20;
    if (d) {
      const free = Math.max(W - l.inset, W * 0.45);
      const fitAcross = (d.across * 2 * 1.55) / PER;
      const seen = fitAcross * PER * (free / H);
      const half = Math.max(0, d.length / 2 - seen / 2 + 1.2);
      // Keep the seat being decided in view
      if (l.focus !== s.focus) {
        s.focus = l.focus;
        const at = l.focus ? d.at(l.focus) : null;
        if (at) s.panTo = at.x;
      }
      s.panTo = THREE.MathUtils.clamp(s.panTo, -half, half);
      s.pan = s.still ? s.panTo : THREE.MathUtils.damp(s.pan, s.panTo, 6, dt);
      deckDist = fitAcross;
      deckRoot.rotation.y = l.facing > 0 ? 0 : Math.PI;
      d.show(l.seatShow);
      d.step(dt);
    }
    const deckAt = (dist: number) => {
      const x = s.pan * l.facing;
      shot.at.set(x, 0, 0.2);
      shot.pos.set(x, dist * Math.sin(DECK_LOOK), dist * Math.cos(DECK_LOOK) + 0.2);
    };

    // The cut's iris, centred where the eye is
    const iris = (r: number, cx = W / 2, cy = H / 2) => {
      const el = l.iris;
      if (!el) return;
      if (r >= 1) {
        el.style.display = "none";
        return;
      }
      el.style.display = "block";
      const R = r * Math.hypot(W, H) * 0.62;
      el.style.background = `radial-gradient(circle at ${cx}px ${cy}px, transparent ${R}px, var(--color-navy) ${R}px, var(--color-navy) ${R + 4}px, var(--color-cream) ${R + 4}px)`;
    };

    const show = (scene: Scene) => {
      s.shown = scene;
      plane.sky.visible = scene !== "seats";
      deckRoot.visible = scene === "seats";
    };

    let roof = s.still ? 1 : THREE.MathUtils.smootherstep(t, FLY_IN * ROOF_AT, FLY_IN * ROOF_AT + ROOF_TIME);
    const pos = shot.pos;
    const at = shot.at;
    const cut = s.still ? 0.01 : 1;

    switch (s.phase) {
      case "arrive":
      case "rest": {
        if (s.shown === "seats") deckAt(deckDist);
        else {
          pos.copy(shot.wide);
          at.copy(shot.wideAt);
          if (s.shown === "away") roof = 0;
        }
        if (s.phase === "arrive" && s.shown === "cabin" && t > FLY_IN * ROOF_AT + ROOF_TIME) {
          s.phase = "rest";
          l.onArrived("cabin");
        }
        iris(1);
        break;
      }
      case "dive": {
        const k = ease(Math.min(s.t / (DIVE * cut), 1));
        pos.lerpVectors(shot.wide, shot.zone, k);
        at.lerpVectors(shot.wideAt, shot.zoneAt, k);
        v.copy(shot.zoneAt).project(camera);
        const closing = (s.t - DIVE * cut * 0.62) / (CLOSE * cut);
        iris(closing <= 0 ? 1 : 1 - Math.min(closing, 1), ((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H);
        if (closing >= 1.15) {
          buildDeck();
          show("seats");
          s.phase = "open";
          s.t = 0;
        }
        break;
      }
      case "close": {
        // Hold the current view while the iris shuts
        if (s.shown === "seats") deckAt(deckDist);
        else {
          pos.copy(shot.wide);
          at.copy(shot.wideAt);
        }
        const k = Math.min(s.t / (CLOSE * cut), 1);
        iris(1 - k);
        if (k >= 1 && s.t > CLOSE * cut + 0.08) {
          const next = s.next ?? "seats";
          if (next === "seats") {
            buildDeck();
            show("seats");
            s.phase = "open";
          } else {
            show(next);
            s.leaving = -1;
            s.phase = next === "away" ? "pull" : "open";
          }
          s.t = 0;
        }
        break;
      }
      case "open": {
        const k = Math.min(s.t / (OPEN * cut), 1);
        if (s.shown === "seats") {
          const settle = ease(Math.min(s.t / (SETTLE * cut), 1));
          deckAt(deckDist * THREE.MathUtils.lerp(1.9, 1, settle));
          iris(ease(k), (W - l.inset) / 2, H / 2);
          if (settle >= 1) {
            s.phase = "rest";
            l.onArrived("seats");
          }
        } else {
          pos.copy(shot.wide);
          at.copy(shot.wideAt);
          iris(ease(k));
          if (k >= 1) {
            s.phase = "rest";
            l.onArrived(s.shown);
          }
        }
        break;
      }
      case "pull": {
        // Out of the cabin: back to the whole plane, the roof closing, then it flies off
        const k = ease(Math.min(s.t / (PULL * cut), 1));
        pos.lerpVectors(shot.zone, shot.wide, k);
        at.lerpVectors(shot.zoneAt, shot.wideAt, k);
        roof = 1 - k;
        iris(ease(Math.min(s.t / (OPEN * cut), 1)));
        if (s.t >= PULL * cut && s.leaving < 0) s.leaving = s.still ? LEAVE : 0;
        if (s.leaving >= LEAVE) {
          s.phase = "rest";
          l.onArrived("away");
        }
        break;
      }
    }
    if (s.shown === "away" && s.phase === "rest") roof = 0;

    // The hero's lens outside, a narrower one over the deck
    if (s.shown === "seats") lens(FOV);
    else {
      fitFrame(camera, aspect);
      horizonLift.value = 0;
    }
    camera.position.copy(pos);
    camera.lookAt(at);
    if (s.shown === "seats" && l.inset > 0) camera.setViewOffset(W, H, l.inset / 2, 0, W, H);
    else camera.clearViewOffset();
    camera.updateMatrixWorld();

    Object.assign(top.current, { open: roof, hover: s.shown === "cabin" ? l.hover : null, chosen: l.chosen });

    // Class names over their cabins, pushed off the fuselage on either side
    cur.body.updateWorldMatrix(true, false);
    axisA.set(-CX + 4, 0, 0).applyMatrix4(cur.body.matrixWorld).project(camera);
    axisB.set(-CX + 26, 0, 0).applyMatrix4(cur.body.matrixWorld).project(camera);
    const ax = (axisB.x - axisA.x) * W;
    const ay = (axisA.y - axisB.y) * H;
    const len = Math.hypot(ax, ay) || 1;
    const [nx, ny] = [-ay / len, ax / len];
    // All below the plane, alternately near and far so they never touch
    const below = ny >= 0 ? 1 : -1;
    const tagsOn = s.shown === "cabin" && swap < 0 && (s.phase === "rest" || s.phase === "arrive") ? THREE.MathUtils.smoothstep(roof, 0.6, 1) : 0;
    CABIN_ZONES.forEach((z, i) => {
      const el = l.labels[z.id];
      if (!el) return;
      v.set((z.from + z.to) / 2 - CX, 0.8, 0).applyMatrix4(cur.body.matrixWorld).project(camera);
      const side = below * H * (i % 2 ? 0.24 : 0.15);
      const x = ((v.x + 1) / 2) * W;
      const y = ((1 - v.y) / 2) * H;
      const [dx, dy] = [nx * side, ny * side];
      el.style.setProperty("--ax", `${x}px`);
      el.style.setProperty("--ay", `${y}px`);
      el.style.setProperty("--lx", `${x + dx}px`);
      el.style.setProperty("--ly", `${y + dy}px`);
      el.style.setProperty("--len", `${Math.hypot(dx, dy)}px`);
      el.style.setProperty("--ang", `${Math.atan2(dy, dx)}rad`);
      el.style.opacity = String(tagsOn);
      el.style.visibility = tagsOn > 0.01 ? "visible" : "hidden";
    });

    // Row numbers over the aisle
    const rowsOn = s.shown === "seats" && d;
    for (const [row, el] of l.rowEls) {
      const r = rowsOn ? d.rows.find((x) => x.row === row) : null;
      if (!r) {
        el.style.visibility = "hidden";
        continue;
      }
      v.set(r.x, 0.05, 0).applyMatrix4(deckRoot.matrixWorld).project(camera);
      const x = ((v.x + 1) / 2) * W;
      const y = ((1 - v.y) / 2) * H;
      const inside = v.z < 1 && x > -40 && x < W - l.inset + 20;
      el.style.visibility = inside ? "visible" : "hidden";
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    }
  };

  return {
    top,
    plane,
    deckRoot,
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
        <SkyClouds progress={zero} layers={CLOUDS} />
        <SkyWind patches={WIND} turn={rig.plane.skyTurn} />
      </primitive>
      <primitive object={rig.deckRoot} />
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
