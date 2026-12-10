// Where things are on the kiosk (public/models/contrail-kiosk.glb, built by
// tools/airliner/build_contrail_kiosk.py), in three.js metres: y up, z towards
// whoever stands at it. Keep in step with the builder.
export const KIOSK_MODEL = "/models/contrail-kiosk.glb";

export const HALF_W = 0.37;
export const FRONT_Z = 0.4;
/** The glass; tips are how far each panel leans from upright */
export const SCREEN = { y: 1.15, z: 0.213, tilt: (20 * Math.PI) / 180, w: 0.5, h: 0.4 };
export const SLOT = { y: 0.612, z: 0.41, w: 0.36 };
export const SIGN = { y: 1.555, z: 0.12, tip: (12 * Math.PI) / 180, face: 0.0915, w: 0.6, h: 0.11 };
export const READER = { x: 0.17, y: 0.875, z: 0.348, tilt: (49.4 * Math.PI) / 180, w: 0.18, h: 0.053 };

/** The boarding pass, in the proportions of its artwork (passArt.ts) */
export const PASS = { w: 0.3, h: 0.55 };
