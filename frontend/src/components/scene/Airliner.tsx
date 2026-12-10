"use client";

// The hero airliner (public/models/contrail-airliner.glb, built in Blender by
// tools/airliner/build_contrail_airliner.py; see docs/airliner.md).
//
// Look: every material is swapped by name for an unlit two-tone toon material
// (palette colour on the lit side, the same colour pushed towards lavender on
// the shaded side) with a procedural hand-painted texture on top, plus an
// ink outline drawn as an inverted hull. Matches the
// Blender preview in tools/airliner/preview_contrail_airliner.py.
//
// The plane rides the same Catmull-Rom path as the Ribbon (pose maths in
// flight.ts): at `progress` r its tail sits where the ribbon has been drawn
// to, so it pulls the trail along.
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { useEffect, useImperativeHandle, useMemo, useRef, type RefObject } from "react";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import {
  color,
  dot,
  float,
  mix,
  mx_fractal_noise_float,
  mx_noise_float,
  normalLocal,
  normalView,
  normalWorld,
  positionLocal,
  positionViewDirection,
  smoothstep,
  uniform,
  vec3,
} from "three/tsl";
import * as THREE from "three/webgpu";
import { loadCabin, makeCutaway, type CutMode, type TopView } from "./cabinCut";
import { FLIGHT_DEFAULTS, makeFlight, type FlightOptions, type Vec3 } from "./flight";
import { isLowEnd } from "./perfTier";

type AirlinerProps = Partial<FlightOptions> & {
  /** Path shared with the Ribbon. Without one the plane stays where its
   * parent puts it (nose along -X, up +Y), at `scale`: the globe's little
   * plane is placed that way (home/Globe.tsx) */
  points?: Vec3[];
  /** 0..1 along the path, read every frame */
  progress?: RefObject<number>;
  /** Landing gear, read every frame: 0 stowed (doors shut, gear hidden) to 1 down and locked */
  gear?: RefObject<number>;
  /** The belly cargo hatch, read every frame: 0 shut (only its seam shows) to 1 open */
  hatch?: RefObject<number>;
  /** Outline thickness (model metres); thicker for a plane drawn small */
  ink?: number;
  /** The same, read every frame, for a plane whose drawn size changes */
  inkNow?: RefObject<number>;
  /** See into the plane (cabinCut.ts). "side": round the pointer the skin gives
   * way to the cabin, in a wobbling blob that trails the pointer and closes up
   * again when the pointer rests or leaves. "top": the roof comes off as
   * `topView` says */
  cutaway?: CutMode;
  topView?: RefObject<TopView>;
  /** Advance with an external render loop, even if the parent canvas is paused. */
  frameRef?: RefObject<((dt: number) => void) | null>;
};

const SRC = "/models/contrail-airliner.glb";

// Fuselage tip in the authored model's coordinates, before scale or pose.
export const AIRLINER_NOSE_TIP = [-14.596, -0.3514, 0] as const;

// sRGB palette, same as the Blender builder
const PALETTE: Record<string, string> = {
  paint: "#F3E6D3",
  glass: "#34406B",
  metal: "#D3D0E0",
  dark: "#1D2033",
  fan: "#CFCBE0",
  line: "#E2287E",
  trim: "#3A3F63",
  shadow: "#B9B2D8",
  glint: "#C9DBF7",
};
const SHADE_TINT = "#8E87C0";
const INK = "#2B3150";
// Flat decal colours shade only a little
const FLAT = new Set(["line", "shadow", "glint", "trim", "dark", "glass"]);
// Materials that get an outline; decals (glass, trim, glint, shadow) and
// interior parts don't
const OUTLINED = new Set(["paint", "metal", "line"]);

// Outline thickness in model metres
const INK_WIDTH = 0.085;

// Painted texture: mottle size (per metre) and strength, brush streak
// strength, how dark the silhouette edge gets, and how strong the pale glare
// strokes are on the lit side
const MOTTLE_SCALE = 0.35;
const MOTTLE = 0.22;
const BRUSH = 0.12;
const RIM = 0.72;
const GLARE = 0.8;
const WHITE = new THREE.Color("#FFFFFF");

// How long after the plane appears the hero starts fetching its cabin (ms)
const CABIN_AFTER = 900;

// Landing gear (nodes in the GLB, exported down and locked, doors open; see
// docs/airliner.md): the angle each leg swings through to stow, about its own
// hinge. The nose leg folds forward, the main legs inward under the belly
const STOWED: Record<string, [axis: "x" | "z", angle: number]> = {
  gear_nose: ["z", -Math.PI / 2],
  gear_main_R: ["x", -Math.PI / 2],
  gear_main_L: ["x", Math.PI / 2],
};
const DOORS = ["door_nose_R", "door_nose_L"];
// Over the 0..1 gear value: the doors swing open first, then the legs come down
const DOORS_OPEN: [number, number] = [0, 0.3];
const LEGS_DOWN: [number, number] = [0.2, 1];
// The cargo hatch (hatch_cargo, exported open, and hatch_cargo_bay, the hold
// behind it): both hidden while it is shut, the door turned about its hinge
const HATCH = "hatch_cargo";
const HATCH_BAY = "hatch_cargo_bay";
const ramp = (g: number, [a, b]: [number, number]) => THREE.MathUtils.smootherstep(g, a, b);

export default function Airliner({
  points,
  progress,
  scale = FLIGHT_DEFAULTS.scale,
  yaw = FLIGHT_DEFAULTS.yaw,
  bank = FLIGHT_DEFAULTS.bank,
  lift,
  pitch,
  pitchAt,
  view,
  gear,
  hatch,
  ink: inkWidth = INK_WIDTH,
  inkNow,
  cutaway,
  topView,
  frameRef,
}: AirlinerProps) {
  const gltf = useLoader(GLTFLoader, SRC);
  const get = useThree((state) => state.get);

  const parts = useMemo(() => {
    // Light from the upper front left, fixed in the world like the poster's sun
    const lightDir = uniform(new THREE.Vector3(-0.45, 0.8, 0.5).normalize());
    const lit = smoothstep(0.02, 0.1, dot(normalWorld, lightDir));

    // Hand-painted surface, in model metres so it sticks to the plane: a soft
    // mottled fill, faint brush streaks running nose to tail, darker towards
    // the silhouette, and broken pale strokes where the light hits hardest.
    // Standard tiers use 2-octave mottle (perceptually identical to 3 octaves);
    // ultra-low-end collapses the 5 per-pixel 3D noise octaves down to 1.
    const lowEnd = isLowEnd();
    const p = positionLocal;
    const mottle = lowEnd
      ? mx_noise_float(p.mul(MOTTLE_SCALE)).mul(MOTTLE)
      : mx_fractal_noise_float(p.mul(MOTTLE_SCALE), 2, 2, 0.5).mul(MOTTLE);
    const facing = dot(normalView, positionViewDirection).clamp(0, 1);
    const rim = mix(float(RIM), float(1), smoothstep(0.05, 0.5, facing));
    const paint = lowEnd
      ? float(1).add(mottle).mul(rim)
      : float(1).add(mottle).add(mx_noise_float(p.mul(vec3(0.08, 2.2, 2.2))).mul(BRUSH)).mul(rim);
    const glare = lowEnd
      ? smoothstep(0.45, 0.85, dot(normalWorld, lightDir)).mul(GLARE * 0.45)
      : smoothstep(0.4, 0.8, dot(normalWorld, lightDir))
          .mul(smoothstep(0.1, 0.45, mx_noise_float(p.mul(vec3(0.06, 3.5, 3.5)).add(vec3(5.3, 1.7, 0)))))
          .mul(GLARE);

    // The hole in the skin and the cabin behind it
    const opening = cutaway ? makeCutaway(cutaway) : null;

    // Each material comes in two: with the hole cut (only with `cutaway`) and
    // without. While the plane is shut the plain ones are drawn: the same
    // picture, without the hole's sums on every pixel of the plane, and without
    // the alpha test that stops the GPU skipping pixels hidden behind nearer ones
    const makeToon = (name: string, cut: boolean) => {
      const base = new THREE.Color(PALETTE[name] ?? PALETTE.paint);
      const shade = base.clone().lerp(new THREE.Color(SHADE_TINT), FLAT.has(name) ? 0.18 : 0.42);
      const m = new THREE.MeshBasicNodeMaterial();
      m.name = `toon-${name}`;
      // The fan blades are single faces; draw both sides so they show from the front
      if (name === "fan") m.side = THREE.DoubleSide;
      // Palette changes only need new uniform values, not another copy of
      // the procedural paint shader for the browser to compile.
      const painted = mix(uniform(shade), uniform(base), lit).mul(paint);
      // Pale strokes only on the big shaded surfaces, not the flat decals
      m.colorNode = FLAT.has(name) ? painted : mix(painted, uniform(base.clone().lerp(WHITE, 0.6)), glare);
      // decals sit a few mm above the skin; nudge them forward in depth too
      if (cut && opening) {
        m.opacityNode = float(1).sub(opening.seen);
        m.alphaTest = 0.5;
        // A clean inked edge where the skin stops
        if (opening.rim) m.colorNode = mix(m.colorNode, color(INK), opening.rim);
      }
      if (!OUTLINED.has(name) || name === "line") {
        m.polygonOffset = true;
        m.polygonOffsetFactor = -1;
        m.polygonOffsetUnits = -1;
      }
      return m;
    };
    const toon = new Map<string, { cut: THREE.MeshBasicNodeMaterial; plain: THREE.MeshBasicNodeMaterial }>();
    const toonFor = (name: string) => {
      let pair = toon.get(name);
      if (!pair) {
        const plain = makeToon(name, false);
        pair = { plain, cut: opening ? makeToon(name, true) : plain };
        toon.set(name, pair);
      }
      return pair;
    };

    const inkSize = uniform(inkWidth);
    const makeInk = (cut: boolean) => {
      const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
      m.name = "ink-hull";
      m.colorNode = color(INK);
      m.positionNode = positionLocal.add(normalLocal.mul(inkSize));
      if (cut && opening) {
        m.opacityNode = float(1).sub(opening.seen);
        m.alphaTest = 0.5;
      }
      return m;
    };
    const inkPlain = makeInk(false);
    const ink = opening ? makeInk(true) : inkPlain;

    const model = gltf.scene.clone(true);
    model.updateMatrixWorld(true);
    const hulls: THREE.BufferGeometry[] = [];
    const meshes: THREE.Mesh[] = [];
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    // Smooth normals for the hull, so it doesn't split at sharp edges
    const hullOf = (geometry: THREE.BufferGeometry) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", geometry.getAttribute("position"));
      if (geometry.index) g.setIndex(geometry.index);
      const merged = mergeVertices(g, 1e-4);
      merged.computeVertexNormals();
      return merged;
    };

    // The parts that never move and sit at the model's own origin (no turn,
    // shift or scale, so their model space is the model's: the painted
    // texture, which is laid in it, comes out the
    // same) are drawn as one mesh per material, and all their outlines as
    // one: a dozen draws instead of about a hundred. The fans, the gear and
    // its doors move, and keep their own meshes
    const moving = new Set(["fan_L", "fan_R", ...Object.keys(STOWED), ...DOORS, HATCH, HATCH_BAY]);
    const inModel = new THREE.Matrix4();
    const toModel = model.matrixWorld.clone().invert();
    const still = (mesh: THREE.Mesh) => {
      for (let o: THREE.Object3D | null = mesh; o && o !== model; o = o.parent) if (moving.has(o.name)) return false;
      inModel.multiplyMatrices(toModel, mesh.matrixWorld);
      return inModel.equals(new THREE.Matrix4());
    };
    const stillParts = new Map<string, THREE.BufferGeometry[]>();
    const stillHulls: THREE.BufferGeometry[] = [];
    // The meshes drawn with toon materials, and the hulls, for swapping the cut in and out
    const skins: { mesh: THREE.Mesh; name: string }[] = [];
    const inks: THREE.Mesh[] = [];
    const dress = (mesh: THREE.Mesh, name: string) => {
      mesh.material = toonFor(name).cut;
      skins.push({ mesh, name });
    };
    const outline = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, name: string) => {
      const hull = new THREE.Mesh(geometry, ink);
      hull.name = `${name}-ink`;
      hull.renderOrder = -1;
      inks.push(hull);
      parent.add(hull);
    };
    for (const mesh of meshes) {
      const name = (mesh.material as THREE.Material).name;
      if (still(mesh)) {
        if (!stillParts.has(name)) stillParts.set(name, []);
        stillParts.get(name)!.push(mesh.geometry);
        if (OUTLINED.has(name)) stillHulls.push(hullOf(mesh.geometry));
        mesh.removeFromParent();
        continue;
      }
      dress(mesh, name);
      if (OUTLINED.has(name)) {
        const merged = hullOf(mesh.geometry);
        hulls.push(merged);
        outline(mesh, merged, mesh.name);
      }
    }
    // In the order the materials first appear in the model
    for (const [name, geometries] of stillParts) {
      const merged = mergeGeometries(geometries, false);
      if (!merged) continue;
      hulls.push(merged);
      const mesh = new THREE.Mesh(merged, toonFor(name).cut);
      mesh.name = `still-${name}`;
      model.add(mesh);
      dress(mesh, name);
      if (name === "paint" || name === "metal") opening?.addShell(merged);
    }
    if (stillHulls.length) {
      const merged = mergeGeometries(stillHulls, false);
      stillHulls.forEach((g) => g.dispose());
      if (merged) {
        hulls.push(merged);
        outline(model, merged, "still");
      }
    }
    // Which set is on: the cut one or the plain one. It starts on the cut one
    // so both sets are built in the first frames, not on the first hover
    const showing = { cut: !!opening, frames: 0 };
    const showCut = (cut: boolean) => {
      if (cut === showing.cut) return;
      showing.cut = cut;
      for (const { mesh, name } of skins) mesh.material = cut ? toon.get(name)!.cut : toon.get(name)!.plain;
      for (const hull of inks) hull.material = cut ? ink : inkPlain;
    };
    if (opening) model.add(opening.group);
    const fans = ["fan_L", "fan_R"].map((n) => model.getObjectByName(n)).filter((o): o is THREE.Object3D => !!o);

    const legs = Object.entries(STOWED).flatMap(([name, [axis, angle]]) => {
      const node = model.getObjectByName(name);
      return node ? [{ node, axis, angle }] : [];
    });
    const doors = DOORS.flatMap((name) => {
      const node = model.getObjectByName(name);
      return node ? [{ node, open: node.rotation.x }] : [];
    });
    const hatchDoor = model.getObjectByName(HATCH);
    const hatchBay = model.getObjectByName(HATCH_BAY);
    const hatchWide = hatchDoor?.rotation.x ?? 0;
    // Without a hatch ref it stays shut
    const setHatch = (h: number) => {
      if (hatchDoor) {
        hatchDoor.rotation.x = hatchWide * THREE.MathUtils.smootherstep(h, 0, 1);
        hatchDoor.visible = h > 0.001;
      }
      if (hatchBay) hatchBay.visible = h > 0.001;
    };
    setHatch(0);
    // Without a gear ref the plane keeps the gear as exported (down)
    const setGear = (g: number) => {
      const down = ramp(g, LEGS_DOWN);
      const open = ramp(g, DOORS_OPEN);
      for (const { node, axis, angle } of legs) {
        node.rotation[axis] = angle * (1 - down);
        node.visible = g > 0.001;
      }
      for (const { node, open: wide } of doors) {
        node.rotation.x = wide * open;
        node.visible = g > 0.001;
      }
    };

    const root = new THREE.Group();
    root.add(model);
    model.scale.setScalar(scale);

    const flight = points ? makeFlight(points, { scale, yaw, bank, lift, pitch, pitchAt, view }) : null;

    // Called every frame with progress (0..1) and delta seconds
    const update = (r: number, dt: number, g: number | undefined, h: number | undefined, width: number | undefined) => {
      if (width !== undefined) inkSize.value = width;
      flight?.pose(r, root.position, root.quaternion);
      if (g !== undefined) setGear(THREE.MathUtils.clamp(g, 0, 1));
      if (h !== undefined) setHatch(THREE.MathUtils.clamp(h, 0, 1));
      for (const fan of fans) fan.rotateX(dt * 9);
    };

    // The cut, for this frame. The pointer is in px from the canvas's corner;
    // `moved` is how long ago it last moved (seconds)
    const look = (camera: THREE.Camera, pointer: { x: number; y: number } | null, moved: number, top: TopView | undefined, dpr: number, seconds: number, dt: number) => {
      if (!opening) return;
      const cut = top ? opening.fromAbove(model, top, dt) : opening.hover(model, camera, pointer, moved, dpr, seconds, dt);
      if (top || ++showing.frames > 2) showCut(cut);
    };

    const materials = [...new Set([...toon.values()].flatMap((pair) => [pair.cut, pair.plain])), ...new Set([ink, inkPlain])];
    // Both versions of the cabin shell can link while the seat picker is
    // closed. These meshes share the real geometry and never get painted.
    const cabinPrograms = () => {
      const group = new THREE.Group();
      const add = (mesh: THREE.Mesh, material: THREE.Material) => {
        const sample = new THREE.Mesh(mesh.geometry, material);
        sample.frustumCulled = false;
        group.add(sample);
      };
      for (const { mesh, name } of skins) {
        const pair = toon.get(name)!;
        add(mesh, pair.plain);
        add(mesh, pair.cut);
      }
      for (const hull of inks) {
        add(hull, inkPlain);
        add(hull, ink);
      }
      opening?.group.traverse((node) => {
        if (node instanceof THREE.Mesh) add(node, node.material as THREE.Material);
      });
      return group;
    };
    return { root, update, look, materials, hulls, opening, cabinPrograms };
  }, [gltf, points, scale, yaw, bank, lift, pitch, pitchAt, view, inkWidth, cutaway]);

  useEffect(
    () => () => {
      parts.materials.forEach((m) => m.dispose());
      parts.hulls.forEach((g) => g.dispose());
      parts.opening?.dispose();
    },
    [parts],
  );

  // The cabin comes after the plane; from above it is wanted straight away
  useEffect(() => {
    const { opening } = parts;
    if (!opening) return;
    // The side hover cutaway never opens on touch-only devices or with reduced motion.
    if (
      cutaway === "side" &&
      (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !window.matchMedia("(any-hover: hover)").matches)
    ) {
      return;
    }
    let gone = false;
    const wait = window.setTimeout(
      () => {
        loadCabin()
          .then((file) => {
            if (gone) return;
            opening.attach(file);
            // Link the interior materials while its parent is hidden. A hover
            // or seat selection can still reveal the cabin immediately.
            const { gl, camera, scene } = get();
            void (gl as unknown as THREE.WebGPURenderer)
              .compileAsync(cutaway === "top" ? parts.cabinPrograms() : opening.inside, camera as unknown as THREE.Camera, scene as unknown as THREE.Scene)
              .catch(() => undefined);
          })
          .catch((error) => {
            // Without its cabin the plane just stays shut
            console.warn("Cabin not loaded", error);
          });
      },
      // Defer cabin load slightly so it never races with the hero's initial paint
      // or MapPlane's closed-shell compileAsync on the same WebGPU renderer.
      CABIN_AFTER,
    );
    return () => {
      gone = true;
      window.clearTimeout(wait);
    };
  }, [parts, cutaway, get]);

  // Where the pointer is over the canvas, and when it last moved
  const pointer = useRef<{ x: number; y: number; at: number } | null>(null);
  const canvas = useThree((s) => s.gl.domElement);
  const hovers = cutaway === "side";
  useEffect(() => {
    if (!hovers || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let rect: DOMRect | null = null;
    const clearRect = () => {
      rect = null;
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      rect ??= canvas.getBoundingClientRect();
      pointer.current = { x: e.clientX - rect.left, y: e.clientY - rect.top, at: performance.now() };
    };
    const leave = () => {
      pointer.current = null;
    };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("resize", clearRect, { passive: true });
    window.addEventListener("scroll", clearRect, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("resize", clearRect);
      window.removeEventListener("scroll", clearRect);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, [hovers, canvas]);

  const frame = ({ viewport, clock, camera }: ReturnType<typeof get>, dt: number) => {
    parts.update(THREE.MathUtils.clamp(progress?.current ?? 1, 0, 1), Math.min(dt, 0.1), gear?.current, hatch?.current, inkNow?.current);
    if (cutaway) {
      const p = pointer.current;
      const moved = p ? (performance.now() - p.at) / 1000 : Infinity;
      parts.look(camera as unknown as THREE.Camera, p, moved, cutaway === "top" ? topView?.current : undefined, viewport.dpr, clock.elapsedTime, Math.min(dt, 0.1));
    }
  };
  useImperativeHandle(frameRef, () => (dt) => frame(get(), dt));
  useFrame((state, dt) => {
    if (!frameRef) frame(state, dt);
  });

  return <primitive object={parts.root} />;
}
