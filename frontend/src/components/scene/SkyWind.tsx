"use client";

// Wind in the open sky, away from the plane: long, faint white strokes like
// the speed lines in the hero poster, each pointed at both ends, lying at a
// slant (rising to the right, with the plane's climb) and sliding slowly
// along itself while it fades in and out, then starting again a little
// further on. They are placed in the fixed 16:9 frame (framing.ts), so the
// layout holds at any window shape.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { smoothstep } from "three/tsl";
import * as THREE from "three/webgpu";
import { FRAME_ASPECT, FRAME_FOV } from "./framing";
import { random, strokeBatch } from "./WindStreaks";

/** A patch of sky to fill with streaks, in frame fractions (x right, y down) */
export type WindPatch = {
  x: [number, number];
  y: [number, number];
  count: number;
  /** Slant in degrees, positive rising to the right */
  angle: number;
  /** Stroke length as a share of the frame's width */
  length?: [number, number];
  /** Sideways bend, as a share of the length (positive bows upwards) */
  bend?: number;
  /** How strong its strokes are, 0-1 (default 1), to keep them faint behind text */
  strength?: number;
};

type SkyWindProps = {
  patches: WindPatch[];
  /** Depth of the strokes (world z; the camera is at 12) */
  z?: number;
  seed?: number;
  /** 0..1, read every frame: turns each stroke round in place to blow the
   * other way (mirrored left to right), one after another (default 0) */
  turn?: RefObject<number>;
};

// How much of the turn each stroke's start is spread over, at random
const TURN_SPREAD = 0.45;

const TINT = "#F4F8FF";
// Thickness as a share of the frame's height, peak opacity, seconds per pass
const WIDTH: [number, number] = [0.003, 0.009];
const OPACITY: [number, number] = [0.35, 0.8];
const PASS: [number, number] = [3.5, 6.5];
const LENGTH: [number, number] = [0.1, 0.24];
// How far a stroke slides along itself over one pass (share of its length)
const SLIDE = 0.6;
const CAMERA_Z = 12;

const between = (rand: () => number, [a, b]: [number, number]) => a + (b - a) * rand();

export default function SkyWind({ patches, z = 0, seed = 11, turn }: SkyWindProps) {
  // With reduced motion the strokes hold still
  const still = useRef(false);
  useEffect(() => {
    still.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  const parts = useMemo(() => {
    const rand = random(seed);
    // Frame size in world units at this depth
    const h = 2 * (CAMERA_Z - z) * Math.tan(THREE.MathUtils.degToRad(FRAME_FOV / 2));
    const w = h * FRAME_ASPECT;
    const strokes = patches.flatMap((patch) =>
      Array.from({ length: patch.count }, (_, i) => {
        // Bow the middle sideways
        const bend = (patch.bend ?? 0.04) * (0.6 + 0.8 * rand());
        // Spread down the patch evenly, jittered, so they don't bunch up
        const fy = patch.y[0] + (patch.y[1] - patch.y[0]) * ((i + 0.3 + 0.4 * rand()) / patch.count);
        const fx = between(rand, patch.x);
        const length = between(rand, patch.length ?? LENGTH) * w;
        const angle = THREE.MathUtils.degToRad(patch.angle + (rand() - 0.5) * 6);
        const thickness = between(rand, WIDTH) * h;
        return {
          bend,
          turn: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, angle)),
          size: new THREE.Vector3(length, thickness / Math.max(0.5 * bend + 0.5, 0.5), 1),
          // Centre of the stroke at the middle of its pass
          x: (fx - 0.5) * w - (length / 2) * Math.cos(angle),
          y: (0.5 - fy) * h - (length / 2) * Math.sin(angle),
          dir: new THREE.Vector2(Math.cos(angle), Math.sin(angle)),
          length,
          pass: between(rand, PASS),
          peak: between(rand, OPACITY) * (patch.strength ?? 1),
          phase: rand(),
          lag: rand() * TURN_SPREAD,
          angle,
        };
      }),
    );
    // All in one draw
    const batch = strokeBatch(
      strokes.map((s) => s.bend),
      TINT,
      (u) => smoothstep(0, 0.2, u).mul(smoothstep(1, 0.85, u)),
    );
    batch.mesh.renderOrder = 1;
    const at = new THREE.Vector3();
    const place = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const yaw = new THREE.Quaternion();
    const along = new THREE.Vector3();
    const yAxis = new THREE.Vector3(0, 1, 0);

    const update = (seconds: number, turned: number) => {
      strokes.forEach((s, i) => {
        const k = (seconds / s.pass + s.phase) % 1;
        const slide = (k - 0.5) * SLIDE * s.length;
        if (turned <= 0) {
          batch.place(i, place.compose(at.set(s.x + s.dir.x * slide, s.y + s.dir.y * slide, z), s.turn, s.size));
        } else {
          // Swung about its middle, about the upright, away from the camera
          const e = THREE.MathUtils.smootherstep(turned, s.lag, s.lag + 1 - TURN_SPREAD);
          q.copy(s.turn).premultiply(yaw.setFromAxisAngle(yAxis, -Math.PI * e));
          along.set(1, 0, 0).applyQuaternion(q);
          const cx = s.x + (s.length / 2) * s.dir.x;
          const cy = s.y + (s.length / 2) * s.dir.y;
          const from = slide - s.length / 2;
          batch.place(i, place.compose(at.set(cx + along.x * from, cy + along.y * from, z + along.z * from), q, s.size));
        }
        batch.opacity[i] = Math.sin(Math.PI * k) ** 1.5 * s.peak;
      });
      batch.changed();
    };

    return { mesh: batch.mesh, update, dispose: batch.dispose };
  }, [patches, z, seed]);

  useEffect(() => parts.dispose, [parts]);

  // Held still, every stroke sits at the middle of its pass at full strength
  useFrame(({ clock }) => parts.update(still.current ? 0 : clock.getElapsedTime(), THREE.MathUtils.clamp(turn?.current ?? 0, 0, 1)));

  return <primitive object={parts.mesh} />;
}
