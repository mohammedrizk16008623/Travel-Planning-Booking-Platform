// Where the home page's scroll story is, shared between the page (which
// measures the scroll) and the 3D canvas (which eases towards it every frame).
// A plain module object: the canvas reads it in useFrame, so writing it never
// re-renders anything.
//
// The story is two moves:
// 1. (`p`, 0..1): the poster clears, the plane flies on as the camera sinks
//    into the hero's own cloud deck until it covers the window; then those
//    clouds blow apart over the world map, a little plane comes down onto it
//    and the search panel docks beside it.
// 2. (`q`, 0..1): after the map, the deck blows back in. The camera sinks
//    under it to reveal Featured Routes with the same clouds overhead.
//
// No three.js here: the page imports this, and three.js loads with the canvas.
import { FRAME_FOV, frameFit } from "@/components/scene/frameMetrics";

export const story = {
  /** 0 the poster → 1 the map and the search panel */
  p: 0,
  /** 0 at #plan → 1 at the top of #trips */
  q: 0,
};

/** Clamp to 0..1 */
export const unit = (x: number) => Math.min(1, Math.max(0, x));

/** Smootherstep of a 0..1 value */
export const ease = (x: number) => {
  const t = unit(x);
  return t * t * t * (t * (t * 6 - 15) + 10);
};

/** The poster's "GO FURTHER": its top-left corner (share of the 16:9 frame's
 * width and height, from the top left), letter size (share of the frame's
 * width) and tilt (degrees, rising to the right). The 3D scene draws the words
 * (Poster.tsx); the page keeps an invisible copy at the same spot that places
 * the magenta rule and the buttons under them (HomeStory.tsx) */
export const TAG = { left: 0.735, top: 0.235, size: 0.0215, tilt: 7 };

// The beats, as shares of the story (0..1)
/** The poster's lettering and buttons have cleared by here */
export const POSTER_END = 0.16;
/** The big plane's flight on and down into the clouds */
export const AWAY: [number, number] = [0.02, 0.44];
/** The camera sinks into the hero's cloud deck until it fills the window */
export const COVER: [number, number] = [0.05, 0.46];
/** The same beat, for what the camera leaves above it */
export const DROP: [number, number] = COVER;
/** From here the map is drawn, under the 3D canvas, ready for when the clouds
 * part */
export const UNDER = 0.3;
/** The deck blows apart over the map */
export const PART: [number, number] = [0.5, 0.92];
/** The little plane starts down onto the map (it then lands in its own time) */
export const LAND_AT = 0.6;
/** The search panel slides in */
export const DOCK: [number, number] = [0.62, 0.88];
/** From here the map and the panel answer the pointer */
export const LIVE = 0.7;

// Leave a short stretch at full cover for the swap in either scroll direction.
export const exitClose = (q: number) => ease((q - 0.02) / 0.42);
export const EXIT_SWAP = 0.47;
export const exitOpen = (q: number) => ease((q - 0.52) / 0.44);

// The second move (story.q, 0..1), scrolled after the map: the deck blows
// back in over it, the camera sinks through the clouds until they are a
// ceiling along the top of the window, and the plane breaks out of the cloud
// base far off. It flies a landing circuit: across the back of the sky first
// (its cargo hatch opens and a suitcase tumbles out towards the camera, its
// straps snap and it comes to rest wide open, a backdrop the travel papers
// spill out onto: Papers.tsx), off the right edge, round, and back in nearer
// and lower on a straight final approach. The scroll rests on the papers;
// then the wind takes them, the empty case drops away, and the plane touches
// down on a runway along the bottom of the window and rolls out. Below the
// runway the page goes on underground (Underground.tsx)
/** How long each move is to scroll, in window heights */
export const SPANS = { first: 2, second: 4 };
/** The deck blows back in over the map */
export const CLOSE: [number, number] = [0.02, 0.13];
/** The camera sinks through it: every cloud goes up the frame */
export const SINK: [number, number] = [0.13, 0.25];
/** From here the map under the clouds is no longer drawn */
export const BELOW = 0.2;
/** The plane's first pass, far off across the back of the sky, from the
 * cloud base to past the right edge */
export const DOWNWIND: [number, number] = [0.15, 0.64];
/** The cargo hatch swings open, and shut again once the case is out */
export const HATCH: [number, number] = [0.27, 0.31];
export const HATCH_SHUT: [number, number] = [0.36, 0.4];
/** The suitcase drops out and tumbles towards the camera to where it rests */
export const FALL: [number, number] = [0.3, 0.4];
/** Its straps snap, then its lid flies open */
export const SNAP: [number, number] = [0.38, 0.41];
export const LID: [number, number] = [0.4, 0.45];
/** The papers spill out and flutter down onto it */
export const SPILL: [number, number] = [0.42, 0.5];
/** The scroll rests here with the papers laid out: they can be picked */
export const PIN: [number, number] = [0.5, 0.62];
/** The wind takes them, and the empty case drops away */
export const WIND: [number, number] = [0.62, 0.72];
export const SPENT: [number, number] = [0.65, 0.74];
/** Wheels down, while the plane is round the turn */
export const GEAR: [number, number] = [0.6, 0.68];
/** The runway comes up from the bottom of the window */
export const GROUND: [number, number] = [0.62, 0.8];
/** The final approach, from the right edge to touchdown; then the roll out,
 * slowing to a stop at the end of the move */
export const FINAL: [number, number] = [0.66, 0.9];

/** The city view's way in and out (CityView.tsx) goes through the same deck:
 * it blows back in from both sides over the map in VEIL_CLOSE_MS, the sky
 * comes back behind it, and it parts again in VEIL_OPEN_MS */
export const VEIL_CLOSE_MS = 1100;
export const VEIL_OPEN_MS = 1500;

/** Narrower than this the page stacks: the map above, the panel below
 * (the same breakpoint as the hero's stacked layout) */
export const STACKED = 5 / 4;

const CAMERA_Z = 12;
const TAN = Math.tan((FRAME_FOV / 2) * (Math.PI / 180));

/** Half the width and height of what the camera sees on the z 0 plane, in
 * world units, for a window of this shape */
export function frameSpan(aspect: number) {
  const halfH = CAMERA_Z * TAN * frameFit(aspect).v;
  return { halfW: halfH * aspect, halfH };
}
