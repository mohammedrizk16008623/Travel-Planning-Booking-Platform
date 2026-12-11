"use client";

// The magenta trail: a Makio MeshLine surface (world-space strip) in the
// poster's flat magenta, with a slow side-to-side wiggle that grows behind the
// plane and a fade to nothing towards its old end.
// `reveal` (0..1) draws it in from the start of the path; scroll drives it.
// The white dashed line is Exhaust.tsx.
import { useFrame } from "@react-three/fiber";
import { MeshLine } from "makio-meshline";
import { useEffect, useMemo, type RefObject } from "react";
import * as THREE from "three/webgpu";
import { attribute, color, float, max, mix, positionLocal, sin, smoothstep, uniform, uv } from "three/tsl";
import { TRAIL_FADE, TRAIL_HOLD, wiggleDir, wiggleNode, wigglePhase } from "./flight";

type Vec3 = [number, number, number];

type RibbonProps = {
  points: Vec3[];
  /** Ribbon width in world units */
  width?: number;
  /** 0..1, read every frame */
  reveal: RefObject<number>;
  /** Share of the path behind the plane kept at full strength, and where it has faded out (defaults in flight.ts) */
  hold?: number;
  fade?: number;
  /** "transport" lets the strip twist naturally with the path; "camera" keeps it flat towards the camera (+z) */
  facing?: "transport" | "camera";
  /** Width multiplier along the path (t 0..1 from its old end) */
  widthAt?: (t: number) => number;
  /** Draw order among the transparent things (default 0) */
  order?: number;
  /** Full strength along its whole length, with no fade at the old end (for a
   * trail that carries on from the end of another) */
  solid?: boolean;
  /** 0..1, read every frame: reels the ribbon in from its old end (default 0, none) */
  reel?: RefObject<number>;
  /** Alive to the pointer: its old end lags after the mouse on a soft spring
   * (the end on the plane stays put), and a faint sheen runs along it, away
   * from the plane. Neither with reduced motion */
  alive?: boolean;
  /** Read every frame: an offset (world units) its end on the plane is moved
   * by, dying away along the last FOLLOW_SPAN of the path, so that end can
   * keep up with the plane rocking about */
  follow?: THREE.Vector3;
  /** 0..1, read every frame: fades the whole ribbon (default none, full strength) */
  strength?: RefObject<number>;
  /** Its colours, lower edge, middle, upper edge and sheen (default the magenta) */
  colors?: readonly [string, string, string, string];
};

// How much of the path (from the plane's end) `follow` moves
const FOLLOW_SPAN = 0.3;

// ---- Alive (the hero's ribbons) ----
// How far the old end is pulled at most (world units, across and up) when the
// pointer is at the window's edge, and how the pull dies away towards the
// plane (a power of the share of the path still to go)
const PULL: [number, number] = [0.32, 0.22];
const PULL_FALLOFF = 1.6;
// The spring after the pointer: stiffness and damping (per second); a little
// under-damped, so it swings past and settles
const SPRING = 16;
const DAMPING = 4.6;
// The sheen: bands along the ribbon, how fast they run (bands a second), how
// narrow they are (a power), and how strong (share of the way to SHEEN)
const SHEEN_BANDS = 1.6;
const SHEEN_SPEED = 0.16;
const SHEEN_NARROW = 14;
const SHEEN_STRENGTH = 0.22;
const SHEEN_MAGENTA = "#FFD6EA";

// Where the pointer is over the window (-1..1, y up), shared by every ribbon
const pointer = { x: 0, y: 0, users: 0 };
const onPointer = (e: PointerEvent) => {
  if (e.pointerType === "touch") return;
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = 1 - (e.clientY / window.innerHeight) * 2;
};

// Path samples; reveal trims the strip by row
const SAMPLES = 200;

// Flat poster colour, as in the concept: a clean magenta, a shade deeper along
// the lower edge and a touch lighter along the top, with no texture on it
const SHADE_MAGENTA = "#C21C6E";
const FILL_MAGENTA = "#DE2A82";
const LIGHT_MAGENTA = "#EA4A95";
const MAGENTA = [SHADE_MAGENTA, FILL_MAGENTA, LIGHT_MAGENTA, SHEEN_MAGENTA] as const;
export default function Ribbon({
  points,
  width = 0.42,
  reveal,
  hold = TRAIL_HOLD,
  fade = TRAIL_FADE,
  facing = "transport",
  widthAt,
  order = 0,
  solid = false,
  reel,
  alive = false,
  follow,
  strength,
  colors = MAGENTA,
}: RibbonProps) {
  const faded = !!strength;
  const parts = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    const sampled = curve.getPoints(SAMPLES).flatMap((p) => [p.x, p.y, p.z]);

    const ribbon = new MeshLine()
      .lines(sampled)
      .lineWidth(width)
      .widthCallback(widthAt ?? null)
      // On tight turns, pinch the inner edge instead of rejecting the path
      .join({ inner: "clip" })
      .surface({ frame: facing === "camera" ? "fixed-up" : "transport", up: [0, 0, 1], uvMode: "distance", side: THREE.DoubleSide })
      .needsUV(true)
      .build();
    ribbon.frustumCulled = false;
    const geometry = ribbon.geometry as THREE.BufferGeometry & { indexCount: number; vertexCount: number };
    const makioMaterial = ribbon.material as THREE.Material;

    // Rows are vertex pairs (one per side). Give each vertex its row's path
    // parameter t and the row's sway direction; the sway itself is worked out
    // on the GPU (it used to be written into the positions every frame)
    const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
    const rows = geometry.vertexCount / 2;
    const tAttr = new Float32Array(pos.count);
    const dirAttr = new Float32Array(pos.count * 3);
    const dir = new THREE.Vector3();
    for (let i = 0; i < rows; i++) {
      const t = i / (rows - 1);
      tAttr[2 * i] = t;
      tAttr[2 * i + 1] = t;
      wiggleDir(curve, t, dir);
      dir.toArray(dirAttr, i * 6);
      dir.toArray(dirAttr, i * 6 + 3);
    }
    geometry.setAttribute("aT", new THREE.BufferAttribute(tAttr, 1));
    geometry.setAttribute("aSway", new THREE.BufferAttribute(dirAttr, 3));

    // Unlit flat colour, fading towards the old end
    const revealU = uniform(0);
    const phase = uniform(0);
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
    material.name = "ribbon";
    const y = uv().y;
    const [SHADE, FILL, LIGHT, SHEEN] = colors;
    material.colorNode = mix(mix(color(SHADE), color(FILL), smoothstep(0, 0.35, y)), color(LIGHT), smoothstep(0.7, 1, y));
    const t = attribute("aT", "float");
    const strengthU = uniform(1);
    const shown = solid ? float(1) : smoothstep(max(revealU.sub(fade), 0), revealU.sub(hold), t);
    if (faded) material.opacityNode = shown.mul(strengthU);
    else if (!solid) material.opacityNode = shown;
    // Sway each row sideways (shared with Exhaust); none at the plane's tail
    const followU = uniform(new THREE.Vector3());
    const swayed = positionLocal
      .add(attribute("aSway", "vec3").mul(wiggleNode(t, revealU, phase)))
      .add(follow ? followU.mul(smoothstep(1 - FOLLOW_SPAN, 1, t)) : 0);
    // Alive: the pointer's pull, all of it at the old end and none at the
    // plane, and the sheen running along it
    const pull = uniform(new THREE.Vector3());
    const sheenTime = uniform(0);
    // Off until it runs, so with reduced motion no band sits still on it
    const sheenOn = uniform(0);
    if (alive) {
      material.positionNode = swayed.add(pull.mul(float(1).sub(t).pow(PULL_FALLOFF)));
      const wave = sin(t.mul(SHEEN_BANDS).add(sheenTime.mul(SHEEN_SPEED)).mul(Math.PI * 2)).mul(0.5).add(0.5);
      const sheen = wave.pow(SHEEN_NARROW).mul(smoothstep(0.15, 0.85, y)).mul(sheenOn).mul(SHEEN_STRENGTH);
      material.colorNode = mix(material.colorNode, color(SHEEN), sheen);
    } else {
      material.positionNode = swayed;
    }
    const spring = { x: 0, y: 0, vx: 0, vy: 0 };
    const still = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    /** Each frame: the spring after the pointer, and the sheen's clock */
    const live = (seconds: number, dt: number) => {
      if (!alive || still) return;
      const step = Math.min(dt, 1 / 30);
      for (const [p, v, to] of [["x", "vx", pointer.x], ["y", "vy", pointer.y]] as const) {
        spring[v] += (SPRING * (to - spring[p]) - DAMPING * spring[v]) * step;
        spring[p] += spring[v] * step;
      }
      pull.value.set(spring.x * PULL[0], spring.y * PULL[1], 0);
      sheenTime.value = seconds;
      sheenOn.value = 1;
    };
    ribbon.material = material;

    // Called every frame with reveal (0..1) and elapsed seconds
    const update = (r: number, s: number, from: number) => {
      // Indices run along the path, 6 per quad
      const quads = geometry.indexCount / 6;
      const first = Math.floor(quads * Math.min(from, r));
      geometry.setDrawRange(first * 6, (Math.floor(quads * r) - first) * 6);
      revealU.value = r;
      phase.value = wigglePhase(s);
    };

    const fadeTo = (v: number) => {
      strengthU.value = v;
    };
    return { ribbon, geometry, material, makioMaterial, update, live, followU, fadeTo };
  }, [points, width, hold, fade, facing, widthAt, solid, alive, follow, faded, colors]);

  useEffect(() => {
    if (!alive) return;
    if (pointer.users++ === 0) window.addEventListener("pointermove", onPointer, { passive: true });
    return () => {
      if (--pointer.users === 0) window.removeEventListener("pointermove", onPointer);
    };
  }, [alive]);

  useEffect(
    () => () => {
      parts.geometry.dispose();
      parts.material.dispose();
      parts.makioMaterial.dispose();
    },
    [parts],
  );

  useFrame(({ clock }, dt) => {
    parts.live(clock.getElapsedTime(), dt);
    if (follow) parts.followU.value.copy(follow);
    if (strength) parts.fadeTo(THREE.MathUtils.clamp(strength.current ?? 1, 0, 1));
    parts.update(THREE.MathUtils.clamp(reveal.current ?? 1, 0, 1), clock.getElapsedTime(), THREE.MathUtils.clamp(reel?.current ?? 0, 0, 1));
  });

  return <primitive object={parts.ribbon} renderOrder={order} />;
}
