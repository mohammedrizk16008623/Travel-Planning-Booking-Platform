"use client";

// Painted clouds floating in the sky, in three depths: small far clouds just
// above the horizon, mid-sky clouds behind the plane, and big foreground
// masses in front of it (they pass over the plane and its trail). Each is a
// flat sprite from sprites/clouds/, placed in screen terms (so the layout holds
// at any distance) but at a real depth, so the plane sits between them.
//
// They drift on their own and slide left as the flight progresses, faster the
// nearer they are, and wrap around once off-screen. Lit with the same grade as
// the cloud horizon (skyLook.ts); the far ones fade into the sky behind them.
import { useFrame, useLoader } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { Fn, If, color, dFdx, dFdy, dot, float, floor, fract, hash, instancedBufferAttribute, mix, select, smoothstep, texture, uniform, uv, varying, vec2, vec3, vec4 } from "three/tsl";
import * as THREE from "three/webgpu";
import { FRAME_FOV } from "./framing";
import { HORIZON, gradeCloud, horizonLift, screenY, skyAt } from "./skyLook";

type SkyCloudsProps = {
  /** The flight's 0..1 progress, read every frame */
  progress: RefObject<number>;
  /** Progress where the scene starts */
  from?: number;
  /** Cloud layout, back to front (defaults to the scroll-flight layout); keep it a constant */
  layers?: CloudLayer[];
  /** Story only: 0..1 as the wind blows the clouds apart, out of the left and
   * right of the frame, those in the middle first (and back: 1..0 blows them
   * in again, the middle last) */
  part?: RefObject<number>;
  /** Story only: how far every cloud has come up the frame (frame heights),
   * the same at every depth, as when the camera tilts down */
  lift?: RefObject<number>;
  /** Blows apart (as `part`) only the clouds lower in the frame than `below`
   * (frame heights from the centre), by `part` 0..1, leaving the high ones */
  partLow?: { below: number; part: RefObject<number> };
};

// One cloud, in frame heights from the centre of the 16:9 frame (framing.ts): x across, y up
// (the horizon is at -0.25), h its height
// (`alive` overrides the layer's)
export type Cloud = { sprite: string; x: number; y: number; h: number; flip?: boolean; alive?: boolean };

export type CloudLayer = {
  /** Depth in world units (the camera is at z 12, the flight path at -2.5..2) */
  z: number;
  /** How far the layer slides left over the whole flight (screen heights) */
  slide: number;
  /** How far it drifts left per second on its own (screen heights) */
  drift: number;
  /** Width of one wrap-around loop (screen heights); wider than any screen */
  period: number;
  /** How much it fades into the sky behind it */
  haze: number;
  /** Draw order among the transparent things (the trail is 0) */
  order: number;
  /** Ink hatching that boils in the shaded parts, like a hand-drawn cel (front clouds) */
  alive?: boolean;
  clouds: Cloud[];
};

export const FLIGHT_LAYERS: CloudLayer[] = [
  {
    z: -40,
    slide: 0.45,
    drift: 0.008,
    period: 3.4,
    haze: 0.35,
    order: -3,
    clouds: [
      { sprite: "far-08", x: -1.25, y: -0.19, h: 0.035 },
      { sprite: "far-01", x: -0.7, y: -0.2, h: 0.04 },
      { sprite: "far-03", x: -0.15, y: -0.17, h: 0.03, flip: true },
      { sprite: "far-02", x: 0.25, y: 0.02, h: 0.03 },
      { sprite: "far-05", x: 0.5, y: -0.21, h: 0.028 },
      { sprite: "far-13", x: 1.05, y: -0.16, h: 0.04 },
      { sprite: "far-10", x: 1.55, y: -0.19, h: 0.035, flip: true },
    ],
  },
  {
    z: -15,
    slide: 1.0,
    drift: 0.015,
    period: 3.8,
    haze: 0.12,
    order: -2,
    clouds: [
      { sprite: "mid-07", x: -1.55, y: -0.1, h: 0.05 },
      { sprite: "mid-03", x: -0.62, y: 0.3, h: 0.13 },
      { sprite: "mid-09", x: 0.05, y: -0.11, h: 0.075, flip: true },
      { sprite: "mid-01", x: 0.42, y: 0.1, h: 0.06 },
      { sprite: "mid-05", x: 0.75, y: 0.36, h: 0.09 },
      { sprite: "mid-11", x: 1.3, y: 0.04, h: 0.12 },
      { sprite: "mid-12", x: 1.85, y: 0.26, h: 0.14, flip: true },
    ],
  },
  {
    z: 6,
    slide: 2.4,
    drift: 0.03,
    period: 4.6,
    haze: 0,
    order: 10,
    clouds: [
      { sprite: "fg-mass-01", x: -0.85, y: -0.38, h: 0.48 },
      { sprite: "fg-mass-03", x: 0.78, y: -0.42, h: 0.42, flip: true },
      { sprite: "fg-tower-02", x: 1.75, y: -0.27, h: 0.62 },
      { sprite: "fg-mass-04", x: -1.95, y: -0.4, h: 0.45 },
    ],
  },
];

// The hatching: diagonal strokes this many to a frame height, broken into dashes,
// redrawn this many times a second, in a dusky lavender ink
const HATCH_LINES = 120;
const HATCH_DASHES = 9;
const HATCH_BOIL = 5;
const HATCH_INK = "#5D4F8F";
const HATCH_STRENGTH = 0.55;

// Blowing apart: the share of the move each cloud takes to leave, how far it
// goes (frame heights, plus up to PART_EXTRA more) and how much it grows
const PART_SHARE = 0.6;
const PART_PUSH = 1.5;
const PART_EXTRA = 0.9;
const PART_GROW = 0.3;
const smoother = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
};
// A steady 0..1 scatter for the nth cloud
const scatter = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

const src = (sprite: string) => `/sprites/clouds/${sprite}.webp`;
const urls = (layers: CloudLayer[]) => [...new Set(layers.flatMap((layer) => layer.clouds.map((c) => src(c.sprite))))];

// The pictures are shared by every SkyClouds (the hero's layers and the deck
// under them use the same big sprites): one copy each on the GPU, let go when
// the last one using it is gone
const users = new Map<THREE.Texture, number>();
function take(tex: THREE.Texture) {
  const n = users.get(tex) ?? 0;
  if (n === 0) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 1;
    tex.needsUpdate = true;
  }
  users.set(tex, n + 1);
  return tex;
}
function release(tex: THREE.Texture) {
  const n = (users.get(tex) ?? 1) - 1;
  if (n > 0) users.set(tex, n);
  else {
    users.delete(tex);
    tex.dispose();
  }
}

// Values that are the same over a whole cloud, read in the pixel shader: up
// to four per cloud in one buffer. WebGPU lets a draw read at most 8 vertex
// buffers, and the quad (2) and three's instance matrices (1) take three of
// them, so the per-cloud values are packed rather than one buffer each
const perCloud = (count: number, values: (i: number) => [number, number, number, number]) => {
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) data.set(values(i), i * 4);
  const attribute = new THREE.InstancedBufferAttribute(data.slice(), 4).setUsage(THREE.DynamicDrawUsage);
  const node = varying(instancedBufferAttribute(attribute)).setInterpolation(
    THREE.InterpolationSamplingType.FLAT,
  ) as unknown as THREE.Node<"vec4">;
  return { node, attribute, data };
};

// Read whichever of the layer's pictures this cloud shows. With several, only
// the one needed is read, with the slopes worked out beforehand (the shader
// can't take them inside the branch), so a pixel costs one read as before
function pick(textures: THREE.Texture[], which: THREE.Node<"float">, at: THREE.Node<"vec2">) {
  if (textures.length === 1) return texture(textures[0], at);
  return Fn(() => {
    const dx = dFdx(at);
    const dy = dFdy(at);
    const out = vec4(0).toVar();
    const read = (i: number) => () => {
      out.assign(texture(textures[i], at).grad(dx, dy));
    };
    let chain = If(which.lessThan(0.5), read(0));
    for (let i = 1; i < textures.length - 1; i++) chain = chain.ElseIf(which.lessThan(i + 0.5), read(i));
    chain.Else(read(textures.length - 1));
    return out;
  })();
}

export default function SkyClouds({ progress, from = 0, layers = FLIGHT_LAYERS, part, lift, partLow }: SkyCloudsProps) {
  const sources = useMemo(() => urls(layers), [layers]);
  const loaded = useLoader(THREE.TextureLoader, sources);
  // With reduced motion the clouds hold still apart from the scroll
  const still = useRef(false);
  useEffect(() => {
    still.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  const parts = useMemo(() => {
    const textures = new Map(sources.map((url, i) => [url, take(loaded[i])]));
    const geometry = new THREE.PlaneGeometry(1, 1);
    // The sky colour behind each pixel, for the haze
    const skyBehind = skyAt(screenY().sub(horizonLift).sub(HORIZON));
    // Seconds, for the hatching; held at 0 with reduced motion
    const time = uniform(0);
    const boil = floor(time.mul(HATCH_BOIL));

    // Each layer is one instanced mesh, its clouds drawn in the order they are
    // listed, as they were when each was a mesh of its own (they share a depth
    // and a draw order, so they were drawn in the order made), so where they
    // overlap the same one is in front. Every cloud's picture, mirroring,
    // hatching and size go in per cloud
    const batches = layers.map((layer) => {
      const count = layer.clouds.length;
      const pictures = [...new Set(layer.clouds.map((c) => src(c.sprite)))];
      const layerTextures = pictures.map((url) => textures.get(url)!);
      const sizeOf = (cloud: Cloud) => textures.get(src(cloud.sprite))!.image as { width: number; height: number };
      const alive = layer.clouds.map((cloud) => cloud.alive ?? layer.alive ?? false);
      // Which picture, mirrored or not, its width over its height, hatched or not
      const cloudInfo = perCloud(count, (i) => {
        const c = layer.clouds[i];
        return [pictures.indexOf(src(c.sprite)), c.flip ? 1 : 0, sizeOf(c).width / sizeOf(c).height, alive[i] ? 1 : 0];
      });
      const buffers = [cloudInfo];
      const which = cloudInfo.node.x;
      const flipped = cloudInfo.node.y;
      const uvs = uv();
      const coords = select(flipped.greaterThan(0.5), vec2(float(1).sub(uvs.x), uvs.y), uvs);
      const paint = pick(layerTextures, which, coords).toVar();
      const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
      const graded = gradeCloud(paint.rgb, layer.haze, skyBehind);
      if (alive.some(Boolean)) {
        // Across the strokes (x + y, so they run top-left to bottom-right) and
        // along them, in strokes and dashes; each redraw nudges the strokes
        // and re-rolls which dashes show, so the shading flickers like a pencil
        const aspect = cloudInfo.node.z;
        const hatched = cloudInfo.node.w;
        // Strokes and dashes per unit of the picture, from the cloud's size
        const hatch = perCloud(count, (i) => [layer.clouds[i].h * HATCH_LINES, layer.clouds[i].h * HATCH_DASHES, 0, 0]);
        buffers.push(hatch);
        const lines = hatch.node.x;
        const dashes = hatch.node.y;
        const across = coords.x.mul(aspect).add(coords.y).mul(lines).add(hash(boil).mul(0.6));
        const along = coords.x.mul(aspect).sub(coords.y).mul(dashes);
        const stroke = float(1).sub(smoothstep(0.1, 0.22, fract(across).sub(0.5).abs()));
        const dash = smoothstep(0.35, 0.45, hash(floor(across).mul(7.13).add(floor(along).mul(19.7)).add(boil.mul(31.1))));
        // Only in the shade, away from the soft edges
        const lum = dot(paint.rgb, vec3(0.2126, 0.7152, 0.0722));
        const shade = smoothstep(0.62, 0.4, lum).mul(smoothstep(0.6, 0.95, paint.a));
        // Clouds that aren't hatched mix in none: mix(a, b, 0) is a
        const ink = stroke.mul(dash).mul(shade).mul(HATCH_STRENGTH);
        material.colorNode = mix(graded, color(HATCH_INK), select(hatched.greaterThan(0.5), ink, float(0)));
      } else {
        material.colorNode = graded;
      }
      material.opacityNode = paint.a;
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // At the layer's depth, as each cloud was, so it sorts among the other
      // see-through things the same way
      mesh.position.z = layer.z;
      mesh.renderOrder = layer.order;
      // Cull individual quads below, since the deck extends several screens.
      mesh.frustumCulled = false;
      const sprites = layer.clouds.map((cloud, i) => ({
        cloud, aspect: sizeOf(cloud).width / sizeOf(cloud).height,
        side: 1, luck: scatter(i + 1), luck2: scatter(i * 3 + 7),
      }));
      const sourcesAt = Int32Array.from(sprites, (_, i) => i);
      return { mesh, material, layer, sprites, sourcesAt, buffers };
    });

    const update = (r: number, seconds: number, camera: THREE.PerspectiveCamera, partAll: number, lifted: number, lowBelow = -Infinity, lowPart = 0) => {
      const k = Math.min(Math.max((r - from) / (1 - from), 0), 1);
      time.value = seconds;
      // Placed in the fixed frame (framing.ts), not the window
      const tanHalf = Math.tan(THREE.MathUtils.degToRad(FRAME_FOV / 2));
      const halfY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / (2 * tanHalf * camera.zoom);
      const halfX = halfY * camera.aspect;
      for (const { mesh, layer, sprites, sourcesAt, buffers } of batches) {
        const unit = 2 * (camera.position.z - layer.z) * tanHalf;
        let count = 0;
        let reordered = false;
        for (let i = 0; i < sprites.length; i++) {
          const sprite = sprites[i];
          const { cloud, aspect } = sprite;
          const p = layer.period;
          const shifted = cloud.x - k * layer.slide - seconds * layer.drift;
          let x = ((((shifted + p / 2) % p) + p) % p) - p / 2;
          let y = cloud.y + lifted;
          let size = cloud.h;
          let shown = true;
          const parting = cloud.y < lowBelow ? Math.max(partAll, lowPart) : partAll;
          if (parting <= 0) {
            // Each goes out of the side it is on when the wind starts
            sprite.side = x < 0 ? -1 : 1;
          } else {
            const first = (Math.min(1, Math.abs(x) / 0.9) * 0.8 + sprite.luck * 0.2) * (1 - PART_SHARE);
            const gone = smoother((parting - first) / PART_SHARE);
            // Out of sight it keeps up with its drift, so if the wind turns and
            // blows it back in, it comes from the side nearer its place
            if (gone >= 1) sprite.side = x < 0 ? -1 : 1;
            x += sprite.side * gone * (PART_PUSH + sprite.luck2 * PART_EXTRA);
            y += (sprite.luck - 0.5) * 0.3 * gone;
            size *= 1 + PART_GROW * gone;
            shown = gone < 1;
          }
          if (!shown || Math.abs(x) > halfX + size * aspect / 2 + 0.002 || Math.abs(y) > halfY + size / 2 + 0.002) continue;
          // Keep translucent quads in paint order and move their artwork with them.
          if (sourcesAt[count] !== i) {
            for (const { attribute, data } of buffers) {
              for (let c = 0; c < 4; c++) attribute.array[count * 4 + c] = data[i * 4 + c];
            }
            sourcesAt[count] = i;
            reordered = true;
          }
          const slot = count++ * 16;
          const e = mesh.instanceMatrix.array as Float32Array;
          e[slot] = size * aspect * unit;
          e[slot + 5] = size * unit;
          e[slot + 10] = 1;
          e[slot + 12] = x * unit;
          e[slot + 13] = y * unit;
          e[slot + 15] = 1;
        }
        mesh.count = count;
        if (count) mesh.instanceMatrix.needsUpdate = true;
        if (reordered) for (const { attribute } of buffers) attribute.needsUpdate = true;
      }
    };

    const dispose = () => {
      geometry.dispose();
      batches.forEach((b) => {
        b.material.dispose();
        b.mesh.dispose();
      });
      textures.forEach(release);
    };
    return { meshes: batches.map((b) => b.mesh), update, dispose };
  }, [from, loaded, layers, sources]);

  useEffect(() => parts.dispose, [parts]);

  useFrame(({ camera, clock }) =>
    parts.update(
      progress.current ?? 0,
      still.current ? 0 : clock.getElapsedTime(),
      camera as unknown as THREE.PerspectiveCamera,
      part?.current ?? 0,
      lift?.current ?? 0,
      partLow?.below,
      partLow?.part.current ?? 0,
    ),
  );

  return (
    <group>
      {parts.meshes.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} />
      ))}
    </group>
  );
}
