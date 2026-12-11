"use client";

// FLT-22: the home page's airliner (components/scene/Airliner.tsx) seen from
// above with its roof off (cabinCut.ts "top"), so the cabin classes are picked
// on the plane itself. It flies in, the roof lifts, the chosen class lights up
// and the others dim while the pointer is over one. On a round trip it turns
// round for the return leg. Everything moves from refs read every frame, so
// React never re-renders the scene.
import { useFrame, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three/webgpu";

import Airliner from "@/components/scene/Airliner";
import type { TopView } from "@/components/scene/cabinCut";
import { CABIN_ZONES, CX, type CabinId } from "@/components/scene/cabinShape";
import Stage from "@/components/scene/Stage";

export type PlaneLink = {
  chosen: CabinId;
  hover: CabinId | null;
  offered: CabinId[];
  /** 1 flying out (nose right, or up on a narrow window), -1 coming back */
  facing: 1 | -1;
  /** The class names drawn over the plane, placed every frame */
  labels: Partial<Record<CabinId, HTMLElement | null>>;
  onPick: (id: CabinId) => void;
  onHover: (id: CabinId | null) => void;
};

// The plane's middle (builder metres from its centre), as on the home page's map
const MIDDLE = 2.4;
const FOV = 26;
// How steeply the camera looks down (radians from the horizon)
const LOOK = THREE.MathUtils.degToRad(64);
const FLY_IN = 1.5;
const ROOF_AT = 0.9;
const ROOF_TIME = 1.1;

/** The class under a point on the cabin floor, in the plane's own metres */
function cabinAt(x: number, z: number): CabinId | null {
  if (Math.abs(z) > 1.85) return null;
  const along = x + CX;
  return CABIN_ZONES.find((c) => along >= c.from && along <= c.to)?.id ?? null;
}

export default function CabinPlane({ link, host, paused }: { link: RefObject<PlaneLink>; host: RefObject<HTMLDivElement | null>; paused: boolean }) {
  return (
    <Stage paused={paused} camera={{ fov: FOV, near: 1, far: 400, position: [0, 60, 30] }} style={{ pointerEvents: "none" }}>
      <Suspense fallback={null}>
        <Plane link={link} host={host} />
      </Suspense>
    </Stage>
  );
}

function Plane({ link, host }: { link: RefObject<PlaneLink>; host: RefObject<HTMLDivElement | null> }) {
  const camera = useThree((s) => s.camera) as unknown as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const top = useRef<TopView>({ open: 0, hover: null, chosen: link.current.chosen });
  const turned = useMemo(() => {
    const g = new THREE.Group();
    g.rotation.order = "YXZ";
    return g;
  }, []);
  const centred = useMemo(() => {
    const g = new THREE.Group();
    g.position.x = -MIDDLE;
    return g;
  }, []);
  const motion = useRef({ clock: 0, yaw: NaN, still: false });

  // Prefer a still plane for people who ask for less motion
  useEffect(() => {
    motion.current.still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  // Pointer over the canvas: which class is under it, and a click picks it
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ray = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    const inverse = new THREE.Matrix4();
    const under = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
      ray.setFromCamera(pointer, camera);
      centred.updateWorldMatrix(true, false);
      inverse.copy(centred.matrixWorld).invert();
      ray.ray.applyMatrix4(inverse);
      if (!ray.ray.intersectPlane(floor, hit)) return null;
      const id = cabinAt(hit.x, hit.z);
      return id && link.current.offered.includes(id) ? id : null;
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const id = under(e);
      el.style.cursor = id ? "pointer" : "";
      if (id !== link.current.hover) link.current.onHover(id);
    };
    const leave = () => {
      el.style.cursor = "";
      if (link.current.hover) link.current.onHover(null);
    };
    const click = (e: PointerEvent) => {
      const id = under(e);
      if (id) link.current.onPick(id);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("pointerup", click);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("pointerup", click);
    };
  }, [camera, centred, host, link]);

  const anchor = useMemo(() => new THREE.Vector3(), []);
  const axisA = useMemo(() => new THREE.Vector3(), []);
  const axisB = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    const m = motion.current;
    const l = link.current;
    m.clock += dt;
    const t = m.still ? 10 : m.clock;
    const wide = size.width / size.height >= 1.05;

    // Nose along -X in the model: turn it right (wide) or up (narrow), and back for the return
    const want = wide ? (l.facing > 0 ? Math.PI : 0) : l.facing > 0 ? -Math.PI / 2 : Math.PI / 2;
    m.yaw = Number.isNaN(m.yaw) || m.still ? want : THREE.MathUtils.damp(m.yaw, want, 3.2, dt);

    // Flies in from behind, then floats
    const arrive = THREE.MathUtils.smootherstep(t, 0, FLY_IN);
    const behind = (1 - arrive) * 70;
    const heading = m.yaw + Math.PI;
    const turning = want - m.yaw;
    turned.position.set(-Math.cos(heading) * behind, 0.25 * Math.sin(t * 1.3), Math.sin(heading) * behind);
    turned.rotation.set(
      0.012 * Math.sin(t * 1.1 + 2),
      m.yaw,
      THREE.MathUtils.clamp(turning * 0.35, -0.5, 0.5) + 0.03 * Math.sin(t * 1.9) + 0.015 * Math.sin(t * 4.3 + 1),
    );

    // The camera keeps the whole plane in the window
    const aspect = size.width / size.height;
    const span = wide ? 40 / aspect : 40 * Math.sin(LOOK);
    const across = wide ? 40 * Math.sin(LOOK) * 0.95 : 36 / aspect;
    const tall = Math.max(span, across);
    const far = tall / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2)) + 4;
    camera.position.set(0, far * Math.sin(LOOK), far * Math.cos(LOOK));
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    // The roof lifts once it has arrived
    const roof = m.still ? 1 : THREE.MathUtils.smootherstep(t, FLY_IN * ROOF_AT, FLY_IN * ROOF_AT + ROOF_TIME);
    Object.assign(top.current, { open: roof, hover: l.hover, chosen: l.chosen });

    // Class names over their cabins, pushed off the plane's axis on alternate sides
    centred.updateWorldMatrix(true, false);
    axisA.set(-CX + 4, 0, 0).applyMatrix4(centred.matrixWorld).project(camera);
    axisB.set(-CX + 26, 0, 0).applyMatrix4(centred.matrixWorld).project(camera);
    const ax = (axisB.x - axisA.x) * size.width;
    const ay = (axisA.y - axisB.y) * size.height;
    const len = Math.hypot(ax, ay) || 1;
    const [nx, ny] = [-ay / len, ax / len];
    const push = Math.min(size.width, size.height) * (wide ? 0.2 : 0.17);
    CABIN_ZONES.forEach((zone, i) => {
      const el = l.labels[zone.id];
      if (!el) return;
      anchor.set((zone.from + zone.to) / 2 - CX, 1.2, 0).applyMatrix4(centred.matrixWorld).project(camera);
      const side = i % 2 ? 1 : -1;
      const x = ((anchor.x + 1) / 2) * size.width;
      const y = ((1 - anchor.y) / 2) * size.height;
      const [dx, dy] = [nx * push * side, ny * push * side];
      el.style.setProperty("--ax", `${x}px`);
      el.style.setProperty("--ay", `${y}px`);
      el.style.setProperty("--lx", `${x + dx}px`);
      el.style.setProperty("--ly", `${y + dy}px`);
      el.style.setProperty("--len", `${Math.hypot(dx, dy)}px`);
      el.style.setProperty("--ang", `${Math.atan2(dy, dx)}rad`);
      el.style.opacity = String(THREE.MathUtils.smoothstep(roof, 0.6, 1));
    });
  });

  return (
    <primitive object={turned}>
      <primitive object={centred}>
        <Airliner scale={1} cutaway="top" topView={top} ink={0.05} />
      </primitive>
    </primitive>
  );
}
