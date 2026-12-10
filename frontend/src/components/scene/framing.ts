// The shot is composed for a fixed frame: 16:9 at a 40° vertical field of
// view, like the concept art. Any window shows as much of that frame as fits
// while covering the window (a wider window loses some top and bottom, a
// narrower one some of the sides), so the composition holds at any shape.
//
// Frame.tsx sets the camera's field of view from the window's shape and keeps
// `visible` up to date; the screen-space sky (skyLook.ts) and the cloud
// sprites (SkyClouds.tsx) place things in frame units through it.
import { uniform } from "three/tsl";
import { frameFit } from "./frameMetrics";

export { FRAME_ASPECT, FRAME_FOV, frameFit } from "./frameMetrics";

/** Share of the frame's height the window shows (1 unless the window is wider than 16:9) */
export const visible = uniform(1);

/** Point a camera at the frame for a window of this aspect, and tell the sky shaders how much of it shows */
export function fitFrame(camera: { fov: number; updateProjectionMatrix: () => void }, aspect: number) {
  const { v, fov } = frameFit(aspect);
  visible.value = v;
  camera.fov = fov;
  camera.updateProjectionMatrix();
}
