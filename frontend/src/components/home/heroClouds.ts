// The hero's painted clouds (HeroShot.tsx), kept apart from the scene so the
// page can name their pictures to the browser before three.js has even
// loaded (HomeStory.tsx preloads them, with the model and the horizon). No
// three.js here.
import type { CloudLayer } from "@/components/scene/SkyClouds";

// Clouds framing the plane: small ones on the horizon, a few mid-sky on the
// right, and big masses over the top-left corner, down the left side and along
// the bottom (screen heights from the centre, y up). Every layer sits behind
// the plane and its trails, so a cloud never cuts through them, and each one's
// whole wrap-around loop is filled, so as they drift left new clouds keep
// coming in from the right instead of leaving a stretch of empty sky
export const CLOUDS: CloudLayer[] = [
  {
    z: -40,
    slide: 0,
    drift: 0.008,
    period: 3.4,
    haze: 0.35,
    order: -3,
    clouds: [
      { sprite: "far-01", x: -1.25, y: -0.18, h: 0.035 },
      { sprite: "far-08", x: -0.7, y: -0.19, h: 0.035 },
      { sprite: "far-05", x: -0.3, y: -0.2, h: 0.028 },
      { sprite: "far-03", x: 0.05, y: -0.17, h: 0.03, flip: true },
      { sprite: "far-13", x: 0.5, y: -0.16, h: 0.04 },
      { sprite: "far-02", x: 0.85, y: -0.18, h: 0.03, flip: true },
      { sprite: "far-10", x: 1.2, y: -0.19, h: 0.035, flip: true },
      { sprite: "far-12", x: 1.55, y: -0.17, h: 0.03 },
    ],
  },
  {
    z: -15,
    slide: 0,
    drift: 0.015,
    period: 3.8,
    haze: 0.12,
    order: -2,
    clouds: [
      { sprite: "mid-03", x: -1.35, y: -0.16, h: 0.08 },
      { sprite: "mid-10", x: -0.85, y: -0.17, h: 0.07, flip: true },
      { sprite: "mid-02", x: -0.35, y: -0.18, h: 0.05 },
      { sprite: "mid-04", x: 0.1, y: -0.17, h: 0.05 },
      { sprite: "mid-06", x: 0.42, y: -0.15, h: 0.07, flip: true },
      { sprite: "mid-08", x: 0.74, y: -0.17, h: 0.11 },
      { sprite: "mid-12", x: 1.2, y: -0.16, h: 0.09 },
      { sprite: "mid-07", x: 1.6, y: -0.19, h: 0.045 },
    ],
  },
  {
    // Behind the whole plane (its far wingtip is at about z 0) and every trail,
    // drawn before them, so they always show over these clouds
    z: -4,
    slide: 0,
    drift: 0.006,
    period: 4.6,
    haze: 0,
    order: -1,
    alive: true,
    clouds: [
      // Upper masses: the top-left corner and the left side, more queued on the right
      { sprite: "fg-mass-02", x: -1.6, y: 0.35, h: 0.26 },
      { sprite: "fg-mass-04", x: -0.82, y: 0.42, h: 0.3 },
      { sprite: "fg-mass-01", x: -0.88, y: 0.02, h: 0.4 },
      // Peeking in at the top edge, so the upper row never drifts empty
      { sprite: "fg-mass-01", x: 0.05, y: 0.52, h: 0.2, flip: true },
      { sprite: "fg-mass-04", x: 0.85, y: 0.5, h: 0.2 },
      { sprite: "fg-mass-03", x: 1.6, y: 0.38, h: 0.26, flip: true },
      { sprite: "fg-mass-02", x: -2.2, y: 0.3, h: 0.24, flip: true },
      { sprite: "fg-tower-03", x: 2.05, y: 0.05, h: 0.32 },
      // The bottom row, unbroken all the way round
      { sprite: "fg-bank-01", x: -1.95, y: -0.52, h: 0.18 },
      { sprite: "fg-mass-02", x: -1.35, y: -0.5, h: 0.28, flip: true },
      { sprite: "fg-mass-03", x: -0.5, y: -0.47, h: 0.32 },
      { sprite: "fg-mass-02", x: 0.35, y: -0.52, h: 0.26 },
      { sprite: "fg-bank-02", x: 0.95, y: -0.5, h: 0.2, flip: true },
      { sprite: "fg-mass-01", x: 1.75, y: -0.5, h: 0.3, flip: true },
      { sprite: "fg-mass-04", x: 2.2, y: -0.52, h: 0.28 },
    ],
  },
];

// The sprites the deck below the frame is built from (HeroShot.tsx)
export const DECK_SPRITES = ["fg-mass-01", "fg-mass-03", "fg-mass-02", "fg-mass-04", "fg-tower-03", "fg-mass-02"];

/** Everything the hero's first frame waits for: the model, the horizon band
 * and every cloud picture (the 3D canvas shows nothing until all are in) */
export const HERO_IMAGES = [
  "/sprites/horizon/horizon-band.webp",
  ...new Set([...CLOUDS.flatMap((layer) => layer.clouds.map((c) => c.sprite)), ...DECK_SPRITES].map((s) => `/sprites/clouds/${s}.webp`)),
];
export const HERO_MODEL = "/models/contrail-airliner.glb";
