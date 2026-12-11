// Shared flight pose: where the airliner is and how it is turned at a given
// point (0..1) along the path. Airliner uses it to place the model; Exhaust
// uses it to trace where the tail's exhaust hole has been.
import { sin, smoothstep } from "three/tsl";
import * as THREE from "three/webgpu";

export type Vec3 = [number, number, number];

export type FlightOptions = {
  /** World units per model metre (the model is 34 m long) */
  scale: number;
  /** Turn the nose about world up (radians): positive turns it away from the camera (we see the plane from behind), negative towards it (the engine intakes show) */
  yaw: number;
  /** Roll about the direction of flight (radians); positive lifts the far wing */
  bank: number;
  /** How far below the tail cone's axis the path runs (model metres; defaults to LIFT) */
  lift?: number;
  /** Extra nose-up tilt on top of the path's own climb (radians) */
  pitch?: number;
  /** Extra nose-up tilt that changes along the path (radians at path point r);
   * replaces `pitch` when given, e.g. a landing flare. Keep it a stable
   * (module-level) function: the plane rebuilds when it changes */
  pitchAt?: (r: number) => number;
  /** Turn about the screen's horizontal axis (radians), as if the camera were
   * lower and looking up: positive shows more of the belly and the wings' undersides */
  view?: number;
};

export const FLIGHT_DEFAULTS: FlightOptions = { scale: 0.16, yaw: -0.6, bank: -0.35 };

// The trail (ribbon and exhaust dashes) keeps full strength for TRAIL_HOLD of
// the path behind the plane, then fades to nothing by TRAIL_FADE behind it
export const TRAIL_HOLD = 0.12;
export const TRAIL_FADE = 0.55;

// The trail sways sideways (world units) like it's caught by the wind, in
// slow waves along the path. Near the plane it holds steady: the sway starts
// WIGGLE_FROM of the path behind the plane and reaches full strength by
// WIGGLE_FULL. Ribbon and Exhaust both use these, so they sway together.
const WIGGLE = 0.09;
const WIGGLE_WAVES = 2;
const WIGGLE_SPEED = 1.2;
const WIGGLE_FROM = 0.3;
const WIGGLE_FULL = 0.85;
const SCREEN_Z = new THREE.Vector3(0, 0, 1);

/** Sideways sway at path point t, plane at r, s seconds in */
export function wiggleOffset(t: number, r: number, s: number) {
  const ramp = THREE.MathUtils.smoothstep(r - t, WIGGLE_FROM, WIGGLE_FULL);
  return WIGGLE * ramp * Math.sin(t * WIGGLE_WAVES * Math.PI * 2 + s * WIGGLE_SPEED);
}

/** The same sway worked out on the GPU, for every vertex at once: `t` along
 * the path, `r` how far the trail is drawn, `phase` from wigglePhase */
export function wiggleNode(t: THREE.Node<"float">, r: THREE.Node<"float">, phase: THREE.Node<"float">) {
  return smoothstep(WIGGLE_FROM, WIGGLE_FULL, r.sub(t))
    .mul(WIGGLE)
    .mul(sin(t.mul(WIGGLE_WAVES * Math.PI * 2).add(phase)));
}

/** The sway's phase after `s` seconds, wrapped to one turn here in full
 * precision, so the GPU's sums stay as exact after hours as after seconds */
export const wigglePhase = (s: number) => (s * WIGGLE_SPEED) % (Math.PI * 2);

/** Direction of the sway at t: across the path, in the screen plane */
export function wiggleDir(curve: THREE.Curve<THREE.Vector3>, t: number, target: THREE.Vector3) {
  curve.getTangent(t, target);
  return target.cross(SCREEN_Z).normalize();
}

// The model point (TAIL, -LIFT, 0) sits on the path: the tail cone's tip, a
// little lower, so the ribbon comes out from under the tail and the exhaust
// line above it clears the ribbon's top edge (model metres)
export const TAIL = 19.4;
export const LIFT = 0.6;
// Centre of the exhaust hole at the tip of the tail cone (model metres; the
// tail cone sweeps up 1.55 m), and the hole's radius
export const EXHAUST = new THREE.Vector3(19.4, 1.55, 0);
export const EXHAUST_RADIUS = 0.22;

const SCREEN_X = new THREE.Vector3(1, 0, 0);

export function makeFlight(points: Vec3[], { scale, yaw, bank, lift: drop = LIFT, pitch = 0, pitchAt, view = 0 }: FlightOptions) {
  // Ribbon samples the curve by parameter (getPoints), so poses use getPoint too
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const up = new THREE.Vector3(0, 1, 0);
  const f = new THREE.Vector3();
  const look = new THREE.Vector3();
  const u = new THREE.Vector3();
  const z = new THREE.Vector3();
  const xm = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const roll = new THREE.Quaternion();
  const below = new THREE.Quaternion().setFromAxisAngle(SCREEN_X, -view);
  const lift = new THREE.Vector3();
  const side = new THREE.Vector3();

  /** Pose of the model's root at r: writes its world position and rotation */
  const pose = (r: number, position: THREE.Vector3, quaternion: THREE.Quaternion) => {
    curve.getTangent(r, f);
    // Point the nose along the path, turned a little towards the camera
    look.copy(f).applyAxisAngle(up, yaw).normalize();
    // Then tilt the nose up about the wings' axis
    const tilt = pitchAt ? pitchAt(r) : pitch;
    if (tilt) look.applyAxisAngle(side.crossVectors(look, up).normalize(), tilt);
    // Tail on the path: step forward along the turned nose, not the path
    // tangent, or the yaw swings the tail off the ribbon
    curve.getPoint(r, position);
    position.addScaledVector(look, TAIL * scale);
    // Model axes: nose is -X, up is +Y, right wing is -Z
    u.copy(up).addScaledVector(look, -up.dot(look)).normalize();
    z.crossVectors(look, u).negate();
    xm.copy(look).negate();
    basis.makeBasis(xm, u, z);
    quaternion.setFromRotationMatrix(basis);
    roll.setFromAxisAngle(look, bank);
    quaternion.premultiply(roll);
    if (view) quaternion.premultiply(below);
    position.add(lift.set(0, drop * scale, 0).applyQuaternion(quaternion));
  };

  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  /** World position of a model-space point (metres) when the plane is at r */
  const toWorld = (r: number, local: THREE.Vector3, target: THREE.Vector3) => {
    pose(r, p, q);
    return target.copy(local).multiplyScalar(scale).applyQuaternion(q).add(p);
  };

  return { curve, pose, toWorld };
}
