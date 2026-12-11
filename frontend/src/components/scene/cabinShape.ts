// The airliner's outline and the layout of its cabin, in the numbers the Blender
// builders use (tools/airliner/build_contrail_airliner.py and
// build_contrail_cabin.py; keep them the same). Builder x runs from the nose
// back; in the web's model space x = builder x - CX, y is up and z = -builder y.
export const CABIN_MODEL = "/models/contrail-cabin.glb";
export const CX = 14.6;
export const LENGTH = 34;
const R = 2.1;
const NOSE = 7;
const TAIL0 = 21.5;
const TIP_Z = -0.4;
const TOP_LEN = 4.6;
const BOTTOM_LEN = 6.6;
const NOSE_POW = 0.62;

export const BODY_RADIUS = R;

const ogive = (u: number) => {
  const c = Math.min(Math.max(u, 0), 1);
  return (1 - (1 - c) ** 2) ** NOSE_POW;
};
const noseTop = (t: number) => TIP_Z + (R - TIP_Z) * ogive((t * NOSE) / TOP_LEN);
const noseBottom = (t: number) => TIP_Z - (R + TIP_Z) * ogive((t * NOSE) / BOTTOM_LEN);

/** Fuselage radius at builder x */
export function fr(x: number) {
  if (x < NOSE) {
    const t = Math.max(x / NOSE, 0);
    return (noseTop(t) - noseBottom(t)) / 2;
  }
  if (x <= TAIL0) return R;
  const t = Math.min((x - TAIL0) / (LENGTH - TAIL0), 1);
  return R * (1 - t ** 1.6) + 0.22 * t ** 1.6;
}

/** Height of the fuselage's centre line at builder x */
export function fc(x: number) {
  if (x < NOSE) {
    const t = Math.max(x / NOSE, 0);
    return (noseTop(t) + noseBottom(t)) / 2;
  }
  if (x <= TAIL0) return 0;
  return 1.55 * Math.min((x - TAIL0) / (LENGTH - TAIL0), 1) ** 1.8;
}

/** The wing-box fairing's bulge under the belly; th is measured from the top */
export function belly(x: number, th: number) {
  const u = (x - 8.4) / 12;
  const c = -Math.cos(th);
  if (u <= 0 || u >= 1 || c <= 0) return 0;
  return 0.55 * Math.sin(Math.PI * u) ** 1.4 * c ** 1.3 * (0.55 + 0.45 * Math.sin(th) ** 2);
}

export type CabinId = "first" | "business" | "premium_economy" | "economy";

/** The classes you can pick, nose to tail, in builder x */
export const CABIN_ZONES: { id: CabinId; label: string; from: number; to: number }[] = [
  { id: "first", label: "First", from: 5.0, to: 8.7 },
  { id: "business", label: "Business", from: 8.9, to: 12.9 },
  { id: "premium_economy", label: "Premium economy", from: 15.7, to: 19.1 },
  { id: "economy", label: "Economy", from: 19.3, to: 25.1 },
];
