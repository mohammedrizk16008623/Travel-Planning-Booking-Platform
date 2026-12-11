// Where the big plane's nose is on the screen, written every frame by the 3D
// scene (HeroShot.tsx) and read by the flight readout's ring and leader line
// (HomeStory.tsx), so they stay on the nose as the plane rocks and flies off.
// A plain module object, like story.ts: writing it re-renders nothing
export const heroNose = {
  /** px from the window's top left */
  x: 0,
  y: 0,
  /** The plane is drawn and in frame */
  seen: false,
};

/** Called by the 3D scene each frame */
export function placeHeroNose(x: number, y: number, seen: boolean) {
  heroNose.x = x;
  heroNose.y = y;
  heroNose.seen = seen;
}
