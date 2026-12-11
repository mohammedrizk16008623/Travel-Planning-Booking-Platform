"use client";

// The booking journey's one 3D stage (FLT-22, FLT-28). The home page's
// airliner flies through the sky with its roof off, shaking in the wind, a
// magenta trail behind it, clouds sliding past below and wind streaks around
// it. Pick a cabin and the camera dives through the roof into it; a cream
// iris covers the cut to the seat deck (seatDeck.ts), built from the real
// seat map. When the seats are done the camera comes back out, the roof
// closes and the plane flies off, leaving the sky behind the terminal window
// where the kiosk stands. Everything moves from refs read every frame.
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, type RefObject } from "react";
import * as THREE from "three/webgpu";

import Airliner from "@/components/scene/Airliner";
import type { TopView } from "@/components/scene/cabinCut";
import { CABIN_ZONES, CX, type CabinId } from "@/components/scene/cabinShape";
import Ribbon from "@/components/scene/Ribbon";
import Sky from "@/components/scene/Sky";
import Stage from "@/components/scene/Stage";

import { makeDeck, type Deck } from "./seatDeck";
import type { JourneyLink, Scene } from "./types";

const MIDDLE = 2.4;
const FOV = 26;
const LOOK = THREE.MathUtils.degToRad(64);
const DECK_LOOK = THREE.MathUtils.degToRad(72);
const PER = 2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
const FLY_IN = 1.5;
const ROOF_AT = 0.9;
const ROOF_TIME = 1.1;
// Cuts and moves, in seconds
const DIVE = 1.1;
const CLOSE = 0.32;
const OPEN = 0.5;
const SETTLE = 1.0;
const PULL = 1.1;
const LEAVE = 2.6;

const CLOUD_FILES = [
  ...Array.from({ length: 10 }, (_, i) => `/sprites/clouds/far-${String(i + 3).padStart(2, "0")}.webp`),
  "/sprites/clouds/fg-mass-01.webp",
  "/sprites/clouds/fg-mass-02.webp",
];

const ease = (t: number) => THREE.MathUtils.smootherstep(t, 0, 1);
const zero = { current: 0 };
const full = { current: 1 };

/** The class under a point on the cabin floor, in the plane's own metres */
function cabinAt(x: number, z: number): CabinId | null {
  if (Math.abs(z) > 1.85) return null;
  const along = x + CX;
  return CABIN_ZONES.find((c) => along >= c.from && along <= c.to)?.id ?? null;
}

function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export default function JourneyScene({ link, host, paused }: { link: RefObject<JourneyLink>; host: RefObject<HTMLDivElement | null>; paused: boolean }) {
  return (
    <Stage paused={paused} camera={{ fov: FOV, near: 0.5, far: 600, position: [0, 60, 30] }} style={{ pointerEvents: "none" }}>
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
function makeRig(textures: THREE.Texture[]) {
  let camera = new THREE.PerspectiveCamera();
  let size = { width: 1, height: 1 };
  let link: RefObject<JourneyLink> = { current: null as unknown as JourneyLink };
  const top: RefObject<TopView> = { current: { open: 0, hover: null, chosen: "economy" } };

  const plane = (() => {
    const turned = new THREE.Group();
    turned.rotation.order = "YXZ";
    const centred = new THREE.Group();
    centred.position.x = -MIDDLE;
    // The trail lies flat under the camera: the ribbon's +z is the world's up
    const trail = new THREE.Group();
    trail.rotation.x = -Math.PI / 2;
    return { turned, centred, trail };
  })();
  // From far behind up to the tail (the ribbon's head is its last point)
  const trailPoints = Array.from({ length: 24 }, (_, i) => [19 + (23 - i) * 6, 0, 0.35] as [number, number, number]);

  // Clouds far below, sliding back as the plane flies on
  const clouds = (() => {
    const rand = random(7);
    const group = new THREE.Group();
    const list = Array.from({ length: 16 }, (_, i) => {
      const texture = textures[i % textures.length];
      texture.colorSpace = THREE.SRGBColorSpace;
      const img = texture.image as { width: number; height: number };
      const big = i % textures.length >= 10;
      const w = (big ? 34 : 16) + rand() * 14;
      const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, opacity: big ? 0.9 : 0.75 + rand() * 0.2 });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, (w * img.height) / img.width), material);
      mesh.position.set(-90 + rand() * 180, -18 - rand() * 30, -40 + rand() * 50);
      mesh.renderOrder = -2;
      group.add(mesh);
      return { mesh, speed: 9 + rand() * 7 };
    });
    return { group, list };
  })();

  // Wind streaks round the plane: thin pale strokes, pointed at both ends
  const wind = (() => {
    const rand = random(31);
    const group = new THREE.Group();
    const list = Array.from({ length: 26 }, () => {
      const len = 5 + rand() * 9;
      const w = 0.05 + rand() * 0.07;
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.quadraticCurveTo(len * 0.25, w, len, 0);
      shape.quadraticCurveTo(len * 0.25, -w, 0, 0);
      const geometry = new THREE.ShapeGeometry(shape, 6);
      geometry.rotateX(-Math.PI / 2);
      const material = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, depthWrite: false, opacity: 0 });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.renderOrder = 3;
      group.add(mesh);
      return { mesh, material, life: rand(), speed: 0.35 + rand() * 0.3, z: -12 + rand() * 24, y: -3 + rand() * 6 };
    });
    return { group, list };
  })();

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
      plane.centred.updateWorldMatrix(true, false);
      inverse.copy(plane.centred.matrixWorld).invert();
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

    // The plane: flies in, floats and shakes in the wind, turns for the return
    const wide = aspect >= 1.05;
    const want = wide ? (l.facing > 0 ? Math.PI : 0) : l.facing > 0 ? -Math.PI / 2 : Math.PI / 2;
    s.yaw = Number.isNaN(s.yaw) || s.still ? want : THREE.MathUtils.damp(s.yaw, want, 3.2, dt);
    const arrive = THREE.MathUtils.smootherstep(t, 0, FLY_IN);
    const heading = s.yaw + Math.PI;
    const nose = v.set(-Math.cos(heading), 0, Math.sin(heading));
    let ahead = -(1 - arrive) * 70;
    let sink = 0;
    if (s.leaving >= 0) {
      s.leaving += dt;
      const k = s.leaving / LEAVE;
      ahead += 140 * k * k;
      sink = -30 * k * k;
    }
    const bump = s.still ? 0 : 0.6 + 0.4 * Math.sin(t * 0.7) ** 8;
    plane.turned.position.set(
      nose.x * ahead + bump * 0.04 * Math.sin(t * 17.3),
      0.25 * Math.sin(t * 1.3) + sink + bump * (0.09 * Math.sin(t * 7.3) + 0.05 * Math.sin(t * 13.1 + 1)),
      nose.z * ahead + bump * 0.05 * Math.sin(t * 11.7 + 2),
    );
    plane.turned.rotation.set(
      0.012 * Math.sin(t * 1.1 + 2) + bump * 0.008 * Math.sin(t * 9.1),
      s.yaw,
      THREE.MathUtils.clamp((want - s.yaw) * 0.35, -0.5, 0.5) + 0.03 * Math.sin(t * 1.9) + bump * (0.014 * Math.sin(t * 8.3 + 1) + 0.008 * Math.sin(t * 15.7)),
    );
    plane.turned.updateMatrixWorld(true);

    // Shots: the whole plane, or close over the chosen cabin
    const span = wide ? 40 / aspect : 40 * Math.sin(LOOK);
    const across = wide ? 40 * Math.sin(LOOK) * 0.95 : 36 / aspect;
    const far = (Math.max(span, across) / PER) * 1.12 + 4;
    shot.wideAt.set(0, 0, 0);
    shot.wide.set(0, far * Math.sin(LOOK), far * Math.cos(LOOK));
    const zone = CABIN_ZONES.find((z) => z.id === l.chosen) ?? CABIN_ZONES[3];
    shot.zoneAt.set((zone.from + zone.to) / 2 - CX, 0.4, 0).applyMatrix4(plane.centred.matrixWorld);
    const closeBy = Math.max((zone.to - zone.from) * 1.15, 3.6 / aspect) / PER;
    shot.zone.copy(shot.zoneAt).add(v.set(0, closeBy * 0.97, closeBy * 0.24));

    // The deck: across the window, panned along its rows
    const d = deck.current;
    let deckDist = 20;
    if (d) {
      const free = Math.max(W - l.inset, W * 0.45);
      const fitAcross = (d.across * 2 * 1.55) / PER;
      const visible = fitAcross * PER * (free / H);
      const half = Math.max(0, d.length / 2 - visible / 2 + 1.2);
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
      plane.turned.visible = scene !== "seats";
      clouds.group.visible = scene !== "seats";
      wind.group.visible = scene !== "seats";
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
          plane.turned.visible = false;
          l.onArrived("away");
        }
        break;
      }
    }
    if (s.shown === "away" && s.phase === "rest") roof = 0;

    camera.position.copy(pos);
    camera.lookAt(at);
    if (s.shown === "seats" && l.inset > 0) camera.setViewOffset(W, H, l.inset / 2, 0, W, H);
    else camera.clearViewOffset();
    camera.updateMatrixWorld();

    Object.assign(top.current, { open: roof, hover: s.shown === "cabin" ? l.hover : null, chosen: l.chosen });

    // Clouds slide back under the plane; wind streaks rush past it
    const back = -l.facing * (wide ? 1 : 0);
    const backZ = wide ? 0 : l.facing;
    for (const c of clouds.list) {
      if (!s.still) {
        c.mesh.position.x += back * c.speed * dt;
        c.mesh.position.z += backZ * c.speed * dt;
      }
      if (c.mesh.position.x < -100) c.mesh.position.x += 200;
      if (c.mesh.position.x > 100) c.mesh.position.x -= 200;
      if (c.mesh.position.z < -70) c.mesh.position.z += 110;
      if (c.mesh.position.z > 40) c.mesh.position.z -= 110;
      c.mesh.quaternion.copy(camera.quaternion);
    }
    const planeAt = plane.turned.position;
    for (const w of wind.list) {
      w.life += dt * w.speed * (s.still ? 0 : 1);
      if (w.life > 1) w.life -= 1;
      const travel = (0.5 - w.life) * 70;
      w.mesh.position.set(planeAt.x + nose.x * travel + (wide ? 0 : w.z), w.y, planeAt.z + nose.z * travel + (wide ? w.z : 0));
      w.mesh.rotation.y = heading + Math.PI;
      w.material.opacity = Math.sin(Math.PI * w.life) ** 2 * 0.55 * (s.leaving >= 0 ? Math.max(0, 1 - s.leaving) : 1);
    }

    // Class names over their cabins
    plane.centred.updateWorldMatrix(true, false);
    axisA.set(-CX + 4, 0, 0).applyMatrix4(plane.centred.matrixWorld).project(camera);
    axisB.set(-CX + 26, 0, 0).applyMatrix4(plane.centred.matrixWorld).project(camera);
    const ax = (axisB.x - axisA.x) * W;
    const ay = (axisA.y - axisB.y) * H;
    const len = Math.hypot(ax, ay) || 1;
    const [nx, ny] = [-ay / len, ax / len];
    const push = Math.min(W, H) * (wide ? 0.2 : 0.17);
    const tagsOn = s.shown === "cabin" && (s.phase === "rest" || s.phase === "arrive") ? THREE.MathUtils.smoothstep(roof, 0.6, 1) : 0;
    CABIN_ZONES.forEach((z, i) => {
      const el = l.labels[z.id];
      if (!el) return;
      v.set((z.from + z.to) / 2 - CX, 1.2, 0).applyMatrix4(plane.centred.matrixWorld).project(camera);
      const side = i % 2 ? 1 : -1;
      const x = ((v.x + 1) / 2) * W;
      const y = ((1 - v.y) / 2) * H;
      const [dx, dy] = [nx * push * side, ny * push * side];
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
    clouds,
    wind,
    deckRoot,
    trailPoints,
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
  const textures = useLoader(THREE.TextureLoader, CLOUD_FILES);
  const rig = useMemo(() => makeRig(textures), [textures]);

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
      <primitive object={rig.clouds.group} />
      <primitive object={rig.wind.group} />
      <primitive object={rig.deckRoot} />
      <primitive object={rig.plane.turned}>
        <primitive object={rig.plane.centred}>
          <Airliner scale={1} cutaway="top" topView={rig.top} ink={0.05} />
          <primitive object={rig.plane.trail}>
            <Ribbon points={rig.trailPoints} width={0.55} facing="camera" reveal={full} order={2} />
          </primitive>
        </primitive>
      </primitive>
    </>
  );
}
