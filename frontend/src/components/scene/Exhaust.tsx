"use client";

// The white dashed line above the ribbon, as real 3D geometry: a thin tube
// that traces where the airliner's tail exhaust hole has been. It comes out
// of the hole, bends with the plane's turns and, being geometry rather than
// a screen-space line, gets bigger and smaller with depth like the plane.
//
// Revealed with the same 0..1 progress as the Ribbon and Airliner. Long
// dashes, each a random 35-50% longer than the base, come out of the hole and
// drift back along it. Flat white, no shading; each dash starts at a random
// 50-70% opacity and the line fades to nothing towards its old end.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, type RefObject } from "react";
import { Discard, Fn, If, color, floor, fract, hash, max, smoothstep, uniform, uv } from "three/tsl";
import * as THREE from "three/webgpu";
import {
  EXHAUST,
  EXHAUST_RADIUS,
  FLIGHT_DEFAULTS,
  TRAIL_FADE,
  TRAIL_HOLD,
  makeFlight,
  wiggleDir,
  wiggleOffset,
  type FlightOptions,
  type Vec3,
} from "./flight";

type ExhaustProps = Partial<FlightOptions> & {
  /** Path shared with the Ribbon and Airliner */
  points: Vec3[];
  /** 0..1 along the path, read every frame */
  progress: RefObject<number>;
  /** Share of the path behind the plane kept at full strength, and where it has faded out (defaults in flight.ts) */
  hold?: number;
  fade?: number;
  /** Instead of tracing the path, run straight back from the plane (as posed
   * at `at` along the path) for `length` world units: for a still shot, where
   * the traced line would lie across the ribbon's turns. `tilt` turns it off
   * the plane's axis about the view direction (radians, anticlockwise on screen) */
  straight?: { at: number; length: number; tilt?: number };
};

const WHITE = "#FFFFFF";
// The camera looks down -z, so turning about +z is anticlockwise on screen
const VIEW_AXIS = new THREE.Vector3(0, 0, 1);
// Tube radius as a share of the exhaust hole's
const FILL = 0.85;
// Dashes along the whole path; each dash covers RATIO of its period, times a
// random stretch between STRETCH_MIN and STRETCH_MAX
const DASHES = 7;
const RATIO = 0.18;
const STRETCH_MIN = 1.35;
const STRETCH_MAX = 1.5;
// Dash drift, path shares per second
const DRIFT = 0.12;
// Tube resolution: rings along the path, sides around it
const SEGMENTS = 480;
const SIDES = 10;
// Each dash starts at a random opacity in this range, fading to 0 behind
const OPACITY_MIN = 0.5;
const OPACITY_MAX = 0.7;

// The exhaust's track, parameterised like the ribbon (by curve parameter, not
// arc length), so uv.x on the tube equals progress
class ExhaustCurve extends THREE.Curve<THREE.Vector3> {
  constructor(private readonly at: (r: number, target: THREE.Vector3) => THREE.Vector3) {
    super();
  }
  getPoint(t: number, target = new THREE.Vector3()) {
    return this.at(t, target);
  }
  getPointAt(u: number, target = new THREE.Vector3()) {
    return this.at(u, target);
  }
  getTangentAt(u: number, target = new THREE.Vector3()) {
    return this.getTangent(u, target);
  }
}

export default function Exhaust({
  points,
  progress,
  scale = FLIGHT_DEFAULTS.scale,
  yaw = FLIGHT_DEFAULTS.yaw,
  bank = FLIGHT_DEFAULTS.bank,
  lift,
  pitch,
  view,
  hold = TRAIL_HOLD,
  fade = TRAIL_FADE,
  straight,
}: ExhaustProps) {
  const straightAt = straight?.at;
  const straightLength = straight?.length;
  const straightTilt = straight?.tilt ?? 0;
  const parts = useMemo(() => {
    const flight = makeFlight(points, { scale, yaw, bank, lift, pitch, view });
    // Straight: from `length` behind the plane (u 0) to the exhaust hole (u 1),
    // along the line the plane points down, seen side-on (held at the tail's depth)
    const hole = new THREE.Vector3();
    const back = new THREE.Vector3();
    if (straightAt !== undefined) {
      flight.toWorld(straightAt, EXHAUST, hole);
      flight.toWorld(straightAt, back.copy(EXHAUST).setX(EXHAUST.x + 1), back).sub(hole).normalize();
      // Kept at the tail's depth: truly straight back it heads away from the
      // camera and shrinks to a few dots; flat, it reads across the screen
      back.setZ(0).normalize().applyAxisAngle(VIEW_AXIS, straightTilt);
    }
    const track = new ExhaustCurve((r, target) =>
      straightAt !== undefined
        ? target.copy(hole).addScaledVector(back, (1 - r) * (straightLength ?? 4))
        : flight.toWorld(r, EXHAUST, target),
    );
    const geometry = new THREE.TubeGeometry(track, SEGMENTS, EXHAUST_RADIUS * FILL * scale, SIDES, false);

    // The tube is built ring by ring (SIDES + 1 vertices each). Keep each
    // ring's base position and its sway direction, so it can sway exactly
    // like the ribbon underneath it
    const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const base = arr.slice();
    const ring = SIDES + 1;
    const dirs = new Float32Array((SEGMENTS + 1) * 3);
    const dir = new THREE.Vector3();
    for (let i = 0; i <= SEGMENTS; i++) wiggleDir(flight.curve, i / SEGMENTS, dir).toArray(dirs, i * 3);

    const reveal = uniform(0);
    const drift = uniform(0);
    // Front faces only: with transparency, back faces would double the alpha
    // where the tube overlaps itself
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    material.name = "exhaust";
    material.colorNode = color(WHITE);
    material.opacityNode = Fn(() => {
      const x = uv().x;
      If(x.greaterThan(reveal), () => {
        Discard();
      });
      // Which dash this is stays fixed as the pattern drifts, so each dash
      // keeps its own random length and strength
      const d = x.mul(DASHES).add(drift);
      const dash = floor(d);
      const stretch = hash(dash).mul(STRETCH_MAX - STRETCH_MIN).add(STRETCH_MIN);
      If(fract(d).greaterThan(stretch.mul(RATIO)), () => {
        Discard();
      });
      const strength = hash(dash.add(31.7)).mul(OPACITY_MAX - OPACITY_MIN).add(OPACITY_MIN);
      // Fade out over the old end of the trail, like the ribbon
      return strength.mul(smoothstep(max(reveal.sub(fade), 0), reveal.sub(hold), x));
    })();

    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;

    const update = (r: number, t: number) => {
      // A straight line is all drawn and holds still apart from its dashes
      reveal.value = straightAt !== undefined ? 1 : r;
      drift.value = t * DRIFT * DASHES;
      if (straightAt !== undefined) return;
      for (let i = 0; i <= SEGMENTS; i++) {
        const off = wiggleOffset(i / SEGMENTS, r, t);
        const dx = dirs[i * 3] * off;
        const dy = dirs[i * 3 + 1] * off;
        const dz = dirs[i * 3 + 2] * off;
        for (let j = 0; j < ring; j++) {
          const o = (i * ring + j) * 3;
          arr[o] = base[o] + dx;
          arr[o + 1] = base[o + 1] + dy;
          arr[o + 2] = base[o + 2] + dz;
        }
      }
      pos.needsUpdate = true;
    };

    return { mesh, geometry, material, update };
  }, [points, scale, yaw, bank, lift, pitch, view, hold, fade, straightAt, straightLength, straightTilt]);

  useEffect(
    () => () => {
      parts.geometry.dispose();
      parts.material.dispose();
    },
    [parts],
  );

  useFrame(({ clock }) => {
    parts.update(THREE.MathUtils.clamp(progress.current ?? 1, 0, 1), clock.getElapsedTime());
  });

  return <primitive object={parts.mesh} />;
}
