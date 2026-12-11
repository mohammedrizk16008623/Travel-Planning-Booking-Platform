"use client";

// The air rushing past the airliner, like the white speed lines around the
// plane in reference/hero-direction.webp: thin pale strokes, pointed at both
// ends and thickest towards the front, slightly bent, lying along the
// direction the nose points, around the plane (some nearer the camera than the plane,
// so they cross over it, most further back). Each one slides from ahead of the
// plane to well behind it and fades in and out on the way, then starts again
// somewhere else. Scrolling faster stretches them and makes them stronger.
//
// They follow the plane (pose maths in flight.ts), so they stay with it
// wherever it is on the path.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { color, float, instancedBufferAttribute, instancedDynamicBufferAttribute, positionGeometry, positionLocal, smoothstep, uv, varying } from "three/tsl";
import * as THREE from "three/webgpu";
import { FLIGHT_DEFAULTS, makeFlight, type FlightOptions, type Vec3 } from "./flight";

type WindStreaksProps = Partial<FlightOptions> & {
  /** Path shared with the Ribbon and Airliner */
  points: Vec3[];
  /** 0..1 along the path, read every frame */
  progress: RefObject<number>;
  /** How many streaks, and how far across the flight line they spread (world units) */
  count?: number;
  spread?: number;
  /** 0..1, read every frame: fades them all (default 1) */
  strength?: RefObject<number>;
};

const STREAKS = 16;
const TINT = "#EEF4FF";
// Strip resolution along its length
const SEGMENTS = 40;
// Where a streak travels along the flight line, relative to the plane's
// centre (world units; the plane is ~5.4 long): from AHEAD to BEHIND
const AHEAD = 2.2;
const BEHIND = -5.5;
// Across the flight line in the screen plane, and in depth (+ towards the camera)
const SPREAD = 2.6;
const DEPTH = 1.6;
// Length, thickness (world units), seconds per pass, peak opacity: each a random value in range
const LENGTH: [number, number] = [1.8, 4.6];
const WIDTH: [number, number] = [0.024, 0.07];
const PASS: [number, number] = [1.1, 2.2];
const OPACITY: [number, number] = [0.45, 0.9];
// Sideways bend at the middle, as a share of the length
const BEND = 0.1;
// How much a fast scroll (progress per second) stretches and strengthens them
const RUSH = 6;
const RUSH_MAX = 1;

// A small seeded random, so the streaks look the same on every load
export function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}
const between = (rand: () => number, [a, b]: [number, number]) => a + (b - a) * rand();

// A flat strip along +x from 0 to 1, centred on y 0, its width tapering to
// points at both ends and thickest at 70% of the way (the front)
export function strokeGeometry() {
  const pos: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const u = i / SEGMENTS;
    const w = Math.pow(Math.sin(Math.PI * Math.pow(u, 1.9)), 0.8) * 0.5;
    pos.push(u, w, 0, u, -w, 0);
    uvs.push(u, 1, u, 0);
    if (i < SEGMENTS) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  return g;
}

/** Many strokes in one draw: one instanced mesh, each stroke with its own
 * place (the instance matrix), sideways bend (fixed; it bows the middle, as a
 * share of the length) and strength (`opacity`, set every frame). They are
 * all the one colour, so the order they are drawn in among themselves makes
 * no difference to the picture.
 *
 * The bend is in the stroke's own space, but three places the instance first,
 * so it is added along the stroke's own up axis as placed: `up`, the instance
 * matrix's second column, kept up to date by whoever places them (`place`).
 * Call `changed()` once all are placed */
export function strokeBatch(bends: number[], tint: string, fade: (along: THREE.Node<"float">) => THREE.Node<"float">) {
  const count = bends.length;
  const geometry = strokeGeometry();
  const opacity = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
  opacity.setUsage(THREE.DynamicDrawUsage);
  const up = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  up.setUsage(THREE.DynamicDrawUsage);
  const bend = instancedBufferAttribute(new THREE.InstancedBufferAttribute(Float32Array.from(bends), 1)) as unknown as THREE.Node<"float">;
  const strength = varying(instancedDynamicBufferAttribute(opacity)).setInterpolation(
    THREE.InterpolationSamplingType.FLAT,
  ) as unknown as THREE.Node<"float">;
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  material.colorNode = color(tint);
  material.opacityNode = strength.mul(fade(uv().x));
  // Bow the middle sideways (a parabola along x)
  const x = positionGeometry.x;
  const upAxis = instancedDynamicBufferAttribute(up) as unknown as THREE.Node<"vec3">;
  material.positionNode = positionLocal.add(upAxis.mul(bend.mul(4).mul(x).mul(float(1).sub(x))));
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  const ups = up.array as Float32Array;
  const matrices = mesh.instanceMatrix.array as Float32Array;
  /** Set the ith stroke's matrix (and its up axis with it) */
  const place = (i: number, matrix: THREE.Matrix4) => {
    matrix.toArray(matrices, i * 16);
    ups[i * 3] = matrices[i * 16 + 4];
    ups[i * 3 + 1] = matrices[i * 16 + 5];
    ups[i * 3 + 2] = matrices[i * 16 + 6];
  };
  const changed = () => {
    mesh.instanceMatrix.needsUpdate = true;
    opacity.needsUpdate = true;
    up.needsUpdate = true;
  };
  const dispose = () => {
    geometry.dispose();
    material.dispose();
    mesh.dispose();
  };
  return { mesh, opacity: opacity.array as Float32Array, place, changed, dispose };
}

export default function WindStreaks({
  points,
  progress,
  scale = FLIGHT_DEFAULTS.scale,
  yaw = FLIGHT_DEFAULTS.yaw,
  bank = FLIGHT_DEFAULTS.bank,
  lift,
  pitch,
  view,
  count = STREAKS,
  spread = SPREAD,
  strength,
}: WindStreaksProps) {
  // With reduced motion the streaks hold still
  const still = useRef(false);
  useEffect(() => {
    still.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  const parts = useMemo(() => {
    const flight = makeFlight(points, { scale, yaw, bank, lift, pitch, view });
    const rand = random(7);
    const settings = Array.from({ length: count }, (_, i) => {
      const bend = (rand() - 0.5) * 2 * BEND;
      return {
        bend,
        // Spread evenly across the flight line, then jittered, so they don't bunch up
        across: ((i + 0.5) / count - 0.5) * 2 * spread + (rand() - 0.5) * 0.3,
        depth: (rand() - 0.5) * 2 * DEPTH,
        length: between(rand, LENGTH),
        width: between(rand, WIDTH),
        pass: between(rand, PASS),
        peak: between(rand, OPACITY),
        phase: rand(),
      };
    });
    // Soft along the length too, so the points don't look clipped
    const batch = strokeBatch(
      settings.map((s) => s.bend),
      TINT,
      (u) => smoothstep(0, 0.25, u).mul(smoothstep(1, 0.9, u)),
    );
    batch.mesh.renderOrder = 1;

    const centre = new THREE.Vector3();
    const t = new THREE.Vector3();
    const n = new THREE.Vector3();
    const f = new THREE.Vector3();
    const basis = new THREE.Matrix4();
    const zAxis = new THREE.Vector3(0, 0, 1);
    const at = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    const size = new THREE.Vector3();
    const place = new THREE.Matrix4();
    // Last progress and the smoothed scroll rush, kept between frames
    const state = { lastR: -1, rush: 0 };

    const update = (r: number, seconds: number, dt: number, strength: number) => {
      // Scroll speed, smoothed
      const speed = state.lastR < 0 || dt <= 0 ? 0 : Math.abs(r - state.lastR) / dt;
      state.lastR = r;
      state.rush += (Math.min(speed * RUSH, RUSH_MAX) - state.rush) * Math.min(dt * 4, 1);
      const rush = state.rush;

      flight.toWorld(r, centre.set(0, 0, 0), centre);
      // Along the way the nose points (model -X), so they match the plane's climb
      flight.toWorld(r, t.set(-1, 0, 0), t).sub(centre).normalize();
      // Across the flight line in the screen plane, and the strip's facing
      n.crossVectors(zAxis, t).normalize();
      f.crossVectors(t, n);
      basis.makeBasis(t, n, f);
      turn.setFromRotationMatrix(basis);

      settings.forEach((s, i) => {
        const k = (seconds / s.pass + s.phase) % 1;
        const length = s.length * (1 + rush * 0.8);
        const along = AHEAD + (BEHIND - AHEAD) * k;
        at.copy(centre)
          .addScaledVector(t, along - length * 0.7)
          .addScaledVector(n, s.across)
          .addScaledVector(zAxis, s.depth);
        batch.place(i, place.compose(at, turn, size.set(length, s.width, 1)));
        // In and out over its pass; streaks right through the plane's middle
        // are kept fainter so they don't slice it in two
        const middle = THREE.MathUtils.smoothstep(Math.abs(s.across), 0.2, 0.9);
        batch.opacity[i] = Math.sin(Math.PI * k) * s.peak * (0.55 + 0.45 * middle) * (1 + rush * 0.5) * strength;
      });
      batch.changed();
    };

    return { mesh: batch.mesh, update, dispose: batch.dispose };
  }, [points, scale, yaw, bank, lift, pitch, view, count, spread]);

  useEffect(() => parts.dispose, [parts]);

  useFrame(({ clock }, dt) =>
    parts.update(
      THREE.MathUtils.clamp(progress.current ?? 1, 0, 1),
      still.current ? 0 : clock.getElapsedTime(),
      Math.min(dt, 0.1),
      strength?.current ?? 1,
    ),
  );

  return <primitive object={parts.mesh} />;
}
