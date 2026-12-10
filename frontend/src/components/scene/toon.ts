// The toon look shared by the models built in Blender (the airliner, the
// suitcase): every material, named by role in the GLB, is swapped for an unlit
// two-tone material (palette colour on the lit side, the same colour pushed
// towards lavender on the shaded side) with a procedural hand-painted texture
// on top, and the outlined roles get an ink outline drawn as an inverted hull.
// Matches the Blender preview in tools/airliner/preview_contrail_airliner.py.
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import {
  cameraPosition,
  color,
  dot,
  float,
  mix,
  mx_fractal_noise_float,
  mx_noise_float,
  normalLocal,
  normalWorld,
  positionLocal,
  positionWorld,
  smoothstep,
  step,
  uniform,
  vec3,
} from "three/tsl";
import * as THREE from "three/webgpu";

// sRGB palette, same as the Blender builders
export const PALETTE: Record<string, string> = {
  paint: "#F3E6D3",
  glass: "#34406B",
  metal: "#D3D0E0",
  dark: "#1D2033",
  fan: "#CFCBE0",
  line: "#E2287E",
  trim: "#3A3F63",
  shadow: "#B9B2D8",
  glint: "#C9DBF7",
  // the suitcase's insides
  lining: "#C3BDE0",
  pocket: "#DAD5EC",
};
const SHADE_TINT = "#8E87C0";
const INK = "#2B3150";
// Flat decal colours shade only a little
const FLAT = new Set(["line", "shadow", "glint", "trim", "dark", "glass", "lining", "pocket"]);
// Materials that get an outline; decals (glass, trim, glint, shadow) and
// interior parts don't
const OUTLINED = new Set(["paint", "metal", "line"]);

// Painted texture: mottle size (per metre) and strength, brush streak
// strength, how dark the silhouette edge gets, and how strong the pale glare
// strokes are on the lit side
const MOTTLE_SCALE = 0.35;
const MOTTLE = 0.22;
const BRUSH = 0.12;
const RIM = 0.72;
const GLARE = 0.8;
const WHITE = new THREE.Color("#FFFFFF");
// The lining is quilted: diamonds this many to the model metre, with dashed
// stitching (how dark) and a soft puff in the middle of each (how light)
const QUILT = 9;
const STITCH = 0.2;
const PUFF = 0.1;

type ToonOptions = {
  /** Outline thickness, in model units */
  ink: number;
  /** Where the model is cut away (0 skin .. 1 gone), for the airliner's x-ray */
  seen?: THREE.Node<"float">;
  /** The painted texture's scale against model metres (a small model drawn
   * big wants a finer texture) */
  grain?: number;
};

export function makeToon({ ink: inkWidth, seen, grain = 1 }: ToonOptions) {
  // Light from the upper front left, fixed in the world like the poster's sun
  const lightDir = uniform(new THREE.Vector3(-0.45, 0.8, 0.5).normalize());
  const lit = smoothstep(0.02, 0.1, dot(normalWorld, lightDir));

  // Hand-painted surface, in model metres so it sticks to the model: a soft
  // mottled fill, faint brush streaks along x, darker towards the silhouette,
  // and broken pale strokes where the light hits hardest
  const p = positionLocal.mul(grain);
  const mottle = mx_fractal_noise_float(p.mul(MOTTLE_SCALE), 3, 2, 0.5).mul(MOTTLE);
  const streaks = mx_noise_float(p.mul(vec3(0.08, 2.2, 2.2))).mul(BRUSH);
  const facing = dot(normalWorld, cameraPosition.sub(positionWorld).normalize()).clamp(0, 1);
  const rim = mix(float(RIM), float(1), smoothstep(0.05, 0.5, facing));
  const paint = float(1).add(mottle).add(streaks).mul(rim);
  const glare = smoothstep(0.4, 0.8, dot(normalWorld, lightDir))
    .mul(smoothstep(0.1, 0.45, mx_noise_float(p.mul(vec3(0.06, 3.5, 3.5)).add(vec3(5.3, 1.7, 0)))))
    .mul(GLARE);

  // Diamonds across the lining's face (model x and y: the trays face along z)
  const quilted = (painted: THREE.Node<"vec3">) => {
    const u = positionLocal.x.add(positionLocal.y).mul(QUILT);
    const v = positionLocal.x.sub(positionLocal.y).mul(QUILT);
    const du = u.fract().sub(0.5).abs();
    const dv = v.fract().sub(0.5).abs();
    const seamU = float(1).sub(smoothstep(0.02, 0.05, du)).mul(step(0.45, v.mul(5).fract()));
    const seamV = float(1).sub(smoothstep(0.02, 0.05, dv)).mul(step(0.45, u.mul(5).fract()));
    const stitch = seamU.max(seamV);
    // 0 on the seams, 1 in the middle of a diamond
    const puff = smoothstep(0.08, 0.45, du.min(dv));
    return painted.mul(float(1).sub(stitch.mul(STITCH))).mul(float(1 - PUFF).add(puff.mul(PUFF * 2)));
  };

  const toon = new Map<string, THREE.MeshBasicNodeMaterial>();
  const material = (name: string) => {
    const made = toon.get(name);
    if (made) return made;
    const base = new THREE.Color(PALETTE[name] ?? PALETTE.paint);
    const shade = base.clone().lerp(new THREE.Color(SHADE_TINT), FLAT.has(name) ? 0.18 : 0.42);
    const m = new THREE.MeshBasicNodeMaterial();
    m.name = `toon-${name}`;
    // The fan blades are single faces; draw both sides so they show from the front
    if (name === "fan") m.side = THREE.DoubleSide;
    const painted = mix(color(shade), color(base), lit).mul(paint);
    // Pale strokes only on the big shaded surfaces, not the flat decals
    m.colorNode = name === "lining" ? quilted(painted) : FLAT.has(name) ? painted : mix(painted, color(base.clone().lerp(WHITE, 0.6)), glare);
    if (seen) {
      // Cut away where it is seen through
      m.opacityNode = float(1).sub(seen);
      m.alphaTest = 0.5;
    }
    // decals sit a few mm above the skin; nudge them forward in depth too
    if (!OUTLINED.has(name) || name === "line") {
      m.polygonOffset = true;
      m.polygonOffsetFactor = -1;
      m.polygonOffsetUnits = -1;
    }
    toon.set(name, m);
    return m;
  };

  const ink = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  ink.name = "ink-hull";
  ink.colorNode = color(INK);
  ink.positionNode = positionLocal.add(normalLocal.mul(inkWidth));
  if (seen) {
    ink.opacityNode = float(1).sub(seen);
    ink.alphaTest = 0.5;
  }

  const hulls: THREE.BufferGeometry[] = [];
  /** Swap every material in the model for its toon one and ink the outlined
   * parts; `each` is called with every mesh */
  const dress = (model: THREE.Object3D, each?: (mesh: THREE.Mesh) => void) => {
    const meshes: THREE.Mesh[] = [];
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    for (const mesh of meshes) {
      const name = (mesh.material as THREE.Material).name;
      mesh.material = material(name);
      each?.(mesh);
      if (OUTLINED.has(name)) {
        // Smooth normals for the hull, so it doesn't split at sharp edges
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", mesh.geometry.getAttribute("position"));
        if (mesh.geometry.index) g.setIndex(mesh.geometry.index);
        const merged = mergeVertices(g, 1e-4);
        merged.computeVertexNormals();
        hulls.push(merged);
        const hull = new THREE.Mesh(merged, ink);
        hull.name = `${mesh.name}-ink`;
        hull.renderOrder = -1;
        mesh.add(hull);
      }
    }
  };

  const dispose = () => {
    toon.forEach((m) => m.dispose());
    ink.dispose();
    hulls.forEach((g) => g.dispose());
  };
  return { dress, dispose };
}
