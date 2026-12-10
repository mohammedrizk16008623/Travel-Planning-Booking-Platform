// The fixed frame's numbers (see framing.ts), with no three.js in them, so the
// page's own scripts (story.ts) can use them without pulling in the renderer.
export const FRAME_ASPECT = 16 / 9;
export const FRAME_FOV = 40;

/** Vertical field of view (degrees) and visible share for a window aspect */
export function frameFit(aspect: number) {
  const v = Math.min(1, FRAME_ASPECT / aspect);
  const fov = (2 * Math.atan(Math.tan((FRAME_FOV * Math.PI) / 360) * v) * 180) / Math.PI;
  return { v, fov };
}
