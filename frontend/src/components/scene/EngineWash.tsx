"use client";

// One contrail per engine, like a real airliner's at cruise: a single thick
// white line straight back from each nozzle, starting a short gap behind it,
// narrow at first and spreading wider and puffier the further back it goes,
// with lumpy billowing edges that break up and fade at the far end. The puffs
// drift back along the line, so it looks like air the plane is leaving behind.
// Cel-shaded like the clouds: white on top, a soft lavender shade underneath.
// Drawn in code, no sprites.
//
// For a still shot: the plane is posed once, at `at` along the path.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { color, float, mix, mx_noise_float, smoothstep, uniform, uv, vec3 } from "three/tsl";
import * as THREE from "three/webgpu";
import { FLIGHT_DEFAULTS, makeFlight, type FlightOptions, type Vec3 } from "./flight";
import { isLowEnd } from "./perfTier";

type EngineWashProps = Partial<FlightOptions> & {
  /** Path shared with the Ribbon and Airliner */
  points: Vec3[];
  /** Where the plane sits along the path */
  at: number;
  /** 0..1, read every frame: fades the trails out (default 1) */
  strength?: RefObject<number>;
};

// Nozzle centres in model metres (nose -X, up +Y)
const NOZZLES = [new THREE.Vector3(0.81, -2.35, 6), new THREE.Vector3(0.81, -2.35, -6)];
// Draw order per engine: the far engine's trail (+Z, on the right in the hero)
// goes behind the ribbon (0) but over the clouds (-1); the near one stays in front
const ORDERS = [-0.5, 1];
// In model metres (they follow the plane's size): the clear gap behind the
// nozzle, the trail's length, and its width at the far end
const GAP = 2;
const LENGTH = 42;
const WIDTH = 2.3;
// How narrow it starts (share of the far width), widths per puff along the
// line, and how fast the puffs drift back (puffs per second)
const START = 0.45;
const PUFFS = 1.3;
const DRIFT = 0.35;
const OPACITY = 0.55;
const LIT = "#FFFFFF";
const SHADE = "#CFC7EA";

export default function EngineWash({
  points,
  at,
  scale = FLIGHT_DEFAULTS.scale,
  yaw = FLIGHT_DEFAULTS.yaw,
  bank = FLIGHT_DEFAULTS.bank,
  lift,
  pitch,
  view,
  strength,
}: EngineWashProps) {
  // With reduced motion the trails hold still
  const still = useRef(false);
  useEffect(() => {
    still.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  const parts = useMemo(() => {
    const flight = makeFlight(points, { scale, yaw, bank, lift, pitch, view });
    // A flat strip along +x from 0 to 1, centred across; the shader cuts the shape
    const geometry = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
    const camera = new THREE.Vector3(0, 0, 12);
    const origin = flight.toWorld(at, new THREE.Vector3(0, 0, 0), new THREE.Vector3());
    // Straight back from the nose, and the plane's up, in world terms
    const back = flight.toWorld(at, new THREE.Vector3(1, 0, 0), new THREE.Vector3()).sub(origin).normalize();
    const up = flight.toWorld(at, new THREE.Vector3(0, 1, 0), new THREE.Vector3()).sub(origin).normalize();
    // Each trail stays at its nozzle's depth, so the two run side by side at the
    // same angle on screen, as contrails do seen from far off. Truly straight back
    // they head away from the camera and converge (and cross) in perspective
    const dir = back.clone().setZ(0).normalize();
    const time = uniform(0);
    const shown = uniform(1);

    const lowEnd = isLowEnd();
    const trails = NOZZLES.map((nozzle, i) => {
      const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
      const along = uv().x;
      // Across from the centre line: 0 there, ±1 at the strip's edges
      const across = uv().y.sub(0.5).mul(2);
      // Puffs: noise along the line in steps of about one width, drifting back
      const p = vec3(along.mul(LENGTH / WIDTH / PUFFS).sub(time.mul(DRIFT)), across.mul(0.8), i * 7.3);
      const lump = mx_noise_float(p);
      // Narrow behind the engine, spreading out, the edge lumpier further back
      const spread = mix(float(START), float(1), along.pow(0.6));
      const rough = mix(float(0.12), float(0.4), along);
      const edge = lowEnd
        ? spread.mul(float(0.8).add(lump.mul(rough)))
        : spread.mul(float(0.8).add(lump.mul(rough)).add(mx_noise_float(p.mul(2.7).add(vec3(3.1, 0, 0))).mul(0.06)));
      const body = smoothstep(edge, edge.mul(0.82), across.abs());
      // Fades in out of the gap, breaks into clumps and thins out at the far end
      const clumps = lowEnd
        ? smoothstep(-0.35, 0.2, lump)
        : smoothstep(-0.35, 0.15, mx_noise_float(p.mul(0.5).add(vec3(9, 2, 0))));
      const breakup = mix(float(1), clumps, along);
      const ends = smoothstep(0, 0.025, along).mul(smoothstep(1, 0.6, along));
      material.opacityNode = body.mul(breakup).mul(ends).mul(OPACITY).mul(shown);
      // Lit on top, shaded on the underside, with a lumpy terminator
      const under = across.div(spread).add(lump.mul(0.25));
      material.colorNode = mix(color(LIT), color(SHADE), smoothstep(-0.1, 0.1, under.negate()));
      const mesh = new THREE.Mesh(geometry, material);
      mesh.renderOrder = ORDERS[i];
      mesh.frustumCulled = false;

      const root = flight.toWorld(at, nozzle, new THREE.Vector3()).addScaledVector(dir, GAP * scale);
      // Turn the strip about its own line to face the camera, +y on the plane's up side
      const n = new THREE.Vector3().subVectors(camera, root).cross(dir).normalize();
      if (n.dot(up) < 0) n.negate();
      const f = new THREE.Vector3().crossVectors(dir, n);
      mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(dir, n, f));
      mesh.position.copy(root);
      mesh.scale.set(LENGTH * scale, WIDTH * scale, 1);
      return { mesh, material };
    });

    const update = (seconds: number, strong: number) => {
      time.value = seconds;
      shown.value = strong;
      // Faded right out: nothing to draw (its noise is costly per pixel)
      for (const t of trails) t.mesh.visible = strong > 0;
    };
    const dispose = () => {
      geometry.dispose();
      trails.forEach((t) => t.material.dispose());
    };
    return { meshes: trails.map((t) => t.mesh), update, dispose };
  }, [points, at, scale, yaw, bank, lift, pitch, view]);

  useEffect(() => parts.dispose, [parts]);

  useFrame(({ clock }) => parts.update(still.current ? 0 : clock.getElapsedTime(), strength?.current ?? 1));

  return (
    <group>
      {parts.meshes.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} />
      ))}
    </group>
  );
}
