// The golden sky's colours, shared by the sky backdrop (Sky.tsx) and the
// clouds floating in front of it (SkyClouds.tsx), so both are lit the same
// way: the reference blue, a thin warm haze at the horizon, cloud tops lit
// gold with violet shadows, light from the left.
import { abs, color, dot, exp, float, mix, screenSize, screenUV, smoothstep, uniform, vec3 } from "three/tsl";
import * as THREE from "three/webgpu";
import { FRAME_ASPECT, visible } from "./framing";

// Horizon height (share of the screen height from the bottom)
export const HORIZON = 0.25;

// Scroll story only: how far the horizon has moved up the screen (frame
// heights) because the camera tilts down, and how far the cloud sea has come
// up towards the plane as it descends (0 at cruise, 1 at the cloud tops).
// Both stay 0 in the still hero
export const horizonLift = uniform(0);
export const seaRise = uniform(0);

// Gradient stops by height above the horizon (screen heights), sRGB
export const STOPS: [number, string][] = [
  [0.0, "#EFC9A2"], // thin warm haze
  [0.045, "#9DBEDF"],
  [0.25, "#4C88C3"],
  [0.8, "#2F65A7"],
];

// Cloud grade: multiply for the lit tops (to gold) and the shadows (to violet)
const CLOUD_TOP: [number, number, number] = [1.05, 0.88, 0.7];
const CLOUD_SHADE: [number, number, number] = [0.94, 0.88, 1.04];
// Extra light on the cloud tops on the left, where the light comes from
const SHEEN = 0.3;
const SHEEN_COLOR = "#FFD08A";

// An sRGB hex colour as a linear vec3 node
export const rgb = (hex: string) => {
  const c = new THREE.Color(hex);
  return vec3(c.r, c.g, c.b);
};

// Position of the current pixel in the fixed 16:9 frame (framing.ts), in frame
// heights: x from the frame's left edge, y up from its bottom. The window
// shows the middle of the frame, so these can run past 0..1 at the edges
export const screenX = () =>
  screenUV.x.sub(0.5).mul(screenSize.x.div(screenSize.y)).mul(visible).add(FRAME_ASPECT / 2);
export const screenY = () => float(0.5).add(float(0.5).sub(screenUV.y).mul(visible));

// The sky's colour at a height above the horizon (screen heights)
export function skyAt(h: THREE.Node<"float">) {
  return STOPS.slice(1).reduce<THREE.Node<"vec3">>(
    (col, [at, hex], i) => mix(col, rgb(hex), smoothstep(STOPS[i][0], at, h)),
    rgb(STOPS[0][1]),
  );
}

// Grades a painted cloud: tops to gold, shadows to violet, extra sun on the
// left of the screen, then `haze` (0..1) of the way into `hazeColor`
export function gradeCloud(paint: THREE.Node<"vec3">, haze: THREE.Node<"float"> | number, hazeColor: THREE.Node<"vec3">) {
  const lum = dot(paint, vec3(0.2126, 0.7152, 0.0722));
  const topness = smoothstep(0.45, 0.7, lum);
  const graded = paint.mul(mix(vec3(...CLOUD_SHADE), vec3(...CLOUD_TOP), topness));
  const sheen = topness.mul(exp(abs(screenX()).mul(-0.9))).mul(SHEEN);
  return mix(mix(graded, color(SHEEN_COLOR), sheen), hazeColor, haze);
}
