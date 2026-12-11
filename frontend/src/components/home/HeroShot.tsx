"use client";

// The hero shot (the concept poster as a live scene): the painted sky and
// clouds, the toon airliner big in frame with its nose turned towards the
// camera, its pink trail leaving the tail, looping down and sweeping right
// across the bottom of the screen towards the camera, thin pink strands
// alongside it, engine contrails and wind.
//
// Used held still by the lab page and as the start of the home page's scroll
// story, where `away` (0..1) flies the plane on and rises the cloud deck over
// the window before parting it over #plan; `veil` (0..1) closes and re-opens
// the deck for the city view; `story.q` brings the clouds back over #plan and
// lifts their base into a canopy over Featured Routes (#trips).
import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef, type RefObject } from "react";
import * as THREE from "three/webgpu";
import Airliner, { AIRLINER_NOSE_TIP } from "@/components/scene/Airliner";
import EngineWash from "@/components/scene/EngineWash";
import { makeFlight, type FlightOptions } from "@/components/scene/flight";
import Ribbon from "@/components/scene/Ribbon";
import Sky from "@/components/scene/Sky";
import SkyClouds, { type CloudLayer } from "@/components/scene/SkyClouds";
import SkyWind, { type WindPatch } from "@/components/scene/SkyWind";
import WindStreaks from "@/components/scene/WindStreaks";
import { frameFit } from "@/components/scene/frameMetrics";
import { isLowEnd } from "@/components/scene/perfTier";
import { horizonLift } from "@/components/scene/skyLook";
import { CLOUDS, DECK_SPRITES } from "./heroClouds";
import { placeHeroNose } from "./heroNose";
import Poster from "./Poster";
import { AWAY, COVER, DROP, PART, exitClose, exitOpen, frameSpan, story } from "./story";

export const PATH: [number, number, number][] = [
  [7.12, -2.55, 7],
  [5.38, -2.12, 6.8],
  [4.05, -1.73, 6.6],
  [2.8, -1.49, 6.3],
  [1.39, -1.46, 5.3],
  [-0.3, -1.48, 4.2],
  [-1.94, -1.47, 3.2],
  [-3.65, -1.41, 2],
  [-4.06, -1.24, 2],
  [-4.23, -0.83, 2],
  [-4.06, -0.41, 2],
  [-3.65, -0.25, 2],
  [-1.65, -0.15, 2.5],
];

const FIN_TIP = new THREE.Vector3(19.6, 8.5, 0);
const STRAND_FRAME: [number, number][] = [
  [-0.08, 0.15],
  [0.11, 0.207],
  [0.24, 0.278],
];
const TAN = Math.tan(THREE.MathUtils.degToRad(20));
function strandFrom(path: [number, number, number][], pose: FlightOptions): [number, number, number][] {
  const tip = makeFlight(path, pose).toWorld(AT, FIN_TIP.clone(), new THREE.Vector3());
  const d = 12 - tip.z;
  const points = STRAND_FRAME.map(([fx, fy]): [number, number, number] => [
    (fx - 0.5) * 2 * TAN * (16 / 9) * d,
    (0.5 - fy) * 2 * TAN * d,
    tip.z,
  ]);
  return [...points, tip.toArray()];
}

const RIBBON_FRAME: [number, number, number][] = [
  [2050, 1030, 7.4],
  [1750, 930, 6.7],
  [1400, 835, 6.0],
  [1100, 765, 5.1],
  [850, 712, 4.2],
  [640, 676, 3.3],
  [480, 648, 2.7],
  [375, 618, 2.3],
  [315, 585, 2.1],
  [296, 550, 2],
  [310, 518, 2],
  [352, 498, 2.1],
  [420, 488, 2.2],
  [510, 487, 2.35],
];
const RIBBON_POINTS = 64;
function ribbonFrom(path: [number, number, number][]): [number, number, number][] {
  const tail = new THREE.Vector3(...path[path.length - 1]);
  const shift = tail.clone().sub(new THREE.Vector3(...PATH[PATH.length - 1]));
  const drawn = RIBBON_FRAME.map(([px, py, z]) => {
    const d = 12 - z;
    return new THREE.Vector3(
      (px / 1672 - 0.5) * 2 * TAN * (16 / 9) * d,
      (0.5 - py / 941) * 2 * TAN * d,
      z,
    ).add(shift);
  });
  const curve = new THREE.CatmullRomCurve3([...drawn, tail], false, "centripetal");
  return curve.getSpacedPoints(RIBBON_POINTS).map((p) => p.toArray());
}

const STRANDS = [
  { drop: 78, fan: 0.7, width: 0.075, upTo: 8 },
  { drop: 132, fan: 1.2, width: 0.05, upTo: 7 },
];
function strandsFrom(path: [number, number, number][]): [number, number, number][][] {
  const tail = new THREE.Vector3(...path[path.length - 1]);
  const shift = tail.clone().sub(new THREE.Vector3(...PATH[PATH.length - 1]));
  return STRANDS.map(({ drop, fan, upTo }) => {
    const drawn = RIBBON_FRAME.slice(0, upTo).map(([px, py, z], i, all) => {
      const k = 1 - i / (all.length - 1);
      const d = 12 - z;
      return new THREE.Vector3(
        (px / 1672 - 0.5) * 2 * TAN * (16 / 9) * d,
        (0.5 - (py + drop * (0.35 + fan * k)) / 941) * 2 * TAN * d,
        z,
      ).add(shift);
    });
    return new THREE.CatmullRomCurve3(drawn, false, "centripetal").getSpacedPoints(RIBBON_POINTS).map((p) => p.toArray());
  });
}
const strandLineWidth = (t: number) => (0.6 + 2.4 * (1 - t) ** 1.5) * Math.min(1, (1 - t) / 0.35) ** 0.7;

export const POSE: FlightOptions = { scale: 0.17, yaw: -0.65, pitch: -0.05, bank: -0.2, lift: -0.6, view: 0.3 };
const WIDTH = 0.25;
const AT = 0.985;
const HOLD = 0.9;
const FADE = 2;
const widthAt = (t: number) => 0.3 + 4.7 * (1 - t) ** 1.3;
const strandWidth = (t: number) => 0.3 + 1.1 * (1 - t) ** 1.3;

const WIND: WindPatch[] = [
  { x: [0.8, 1.02], y: [0.26, 0.48], count: 7, angle: 16 },
  { x: [0.5, 0.75], y: [0.5, 0.58], count: 4, angle: 12, length: [0.08, 0.16] },
  { x: [0.62, 0.98], y: [0.08, 0.2], count: 5, angle: 18, length: [0.12, 0.22] },
  { x: [-0.02, 0.24], y: [0.34, 0.5], count: 5, angle: 14, length: [0.1, 0.2] },
];

const DECK_TOP = -0.58;
const DECK_PERIOD = 4.6;
const luck = (n: number) => {
  const s = Math.sin(n * 91.7 + 13.3) * 43758.5453;
  return s - Math.floor(s);
};
function buildDeck(low: boolean): { layers: CloudLayer[]; bottom: number } {
  // Standard tiers keep the exact original 14x16 dense cloud wall (zero gaps);
  // ultra-low-end scales sprites up proportionally with tighter jitter so the
  // vertical & horizontal overlap stays denser than the original with ~41% fewer quads.
  const rows = low ? 11 : 14;
  const across = low ? 12 : 16;
  const step = low ? [0.09, 0.11, 0.145] : [0.07, 0.085, 0.115];
  const heights = low
    ? [
        [0.28, 0.32],
        [0.35, 0.39],
        [0.42, 0.47],
      ]
    : [
        [0.2, 0.23],
        [0.25, 0.28],
        [0.3, 0.34],
      ];
  const jitter = low ? 0.35 : 0.5;
  const hatched = low ? 0 : 0.22;
  const hatchFrom = 5;
  const rowY = (row: number) =>
    DECK_TOP - Array.from({ length: row }, (_, i) => step[Math.min(2, i >> 1)]).reduce((sum, s) => sum + s, 0);
  const clouds = Array.from({ length: rows * across }, (_, n) => {
    const row = Math.floor(n / across);
    const col = n % across;
    return {
      sprite: DECK_SPRITES[Math.floor(luck(n) * DECK_SPRITES.length)],
      x: -DECK_PERIOD / 2 + ((col + (row % 2) * 0.5 + (luck(n + 0.5) - 0.5) * jitter) * DECK_PERIOD) / across,
      y: rowY(row) + (luck(n + 0.25) - 0.5) * (row === rows - 1 ? 0.1 : 0.04),
      h: heights[Math.min(2, row >> 1)][Math.floor(luck(n + 0.75) * 2)],
      flip: luck(n + 0.9) > 0.5,
      alive: hatched > 0 && row >= hatchFrom && luck(n + 0.6) < hatched,
    };
  });
  return {
    layers: [{ z: -4, slide: 0, drift: 0.006, period: DECK_PERIOD, haze: 0, order: 10, clouds }],
    bottom: Math.min(...clouds.map(({ y, h }) => y - h / 2)),
  };
}
const DECK_STANDARD = buildDeck(false);
const DECK_LOW = buildDeck(true);

const NOSE_TIP = new THREE.Vector3(...AIRLINER_NOSE_TIP);
const TRAIL_ORDER = 2;

const RISE = 1.25;
const DROP_BY = -14.6;
const AWAY_ANGLE = 5.7;
const AWAY_DISTANCE = 2.6;
const SINK = 2.3;
const SINK_AT: [number, number] = [0.025, 0.13];
const EYE = new THREE.Vector3(0, 0, 12);
const SHAKE = 0.055;
const SHAKE_TURN = 0.012;
const TRAIL_WIDTH = 0.075;
const TRAIL_POINTS = 48;
const FIN_TRAIL_WIDTH = 0.05;
const REELED = 0.6;
const trailWidthAt = (t: number) => 1 - 0.7 * t;

const smoother = (x: number, [a, b]: [number, number]) => THREE.MathUtils.smootherstep(x, a, b);
const liftHorizon = (rise: number) => (horizonLift.value = rise);

type HeroShotProps = {
  pose?: FlightOptions;
  path?: [number, number, number][];
  /** Landing gear 0 (stowed) to 1 (down) */
  gear?: RefObject<number>;
  /** Story only: 0 on the poster to 1 at the map */
  away?: RefObject<number>;
  /** The poster's lettering: 0 shown → 1 cleared away */
  poster?: RefObject<number>;
  /** Story only: 0..1 as the parted deck blows back in over the map for CityView */
  veil?: RefObject<number>;
};

export default function HeroShot({ pose = POSE, path = PATH, gear, away, poster, veil }: HeroShotProps) {
  const strand = useMemo(() => strandFrom(path, pose), [path, pose]);
  const ribbon = useMemo(() => ribbonFrom(path), [path]);
  const strands = useMemo(() => strandsFrom(path), [path]);
  const end = useRef(1);
  const at = useRef(AT);
  const still = useRef(0);
  const laid = useRef(0);
  const reeled = useRef(0);
  const wash = useRef(1);
  const part = useRef(0);
  const lift = useRef(0);
  const { width, height } = useThree((s) => s.size);
  const aspect = width / Math.max(1, height);
  const deck = isLowEnd() ? DECK_LOW : DECK_STANDARD;

  const flight = useMemo(() => {
    const posed = makeFlight(path, pose);
    const pivot = posed.toWorld(AT, new THREE.Vector3(9, 0, 0), new THREE.Vector3());
    const tail = new THREE.Vector3(...path[path.length - 1]);

    const spot = frameSpan(aspect);
    // Keep the deck's underside visible below the navbar on short screens too.
    const canopyDepth = Math.max(0.19, 100 / Math.max(320, height));
    const canopyLift = (0.5 - canopyDepth) * frameFit(aspect).v - deck.bottom - RISE;
    const halfWidth = (spot.halfW * (12 - pivot.z)) / 12;
    const angle = THREE.MathUtils.degToRad(AWAY_ANGLE);
    const onward = new THREE.Vector3(Math.cos(angle), -Math.sin(angle), 0).multiplyScalar(AWAY_DISTANCE * halfWidth);

    const outer = new THREE.Group();
    const inner = new THREE.Group();
    const left = new THREE.Group();
    const rocked = new THREE.Group();
    left.add(rocked);
    const follow = new THREE.Vector3();
    const scenery = new THREE.Group();
    inner.position.copy(pivot).negate();
    outer.add(inner);

    const arm = tail.clone().sub(pivot);
    const place = (a: number, position: THREE.Vector3, turn: THREE.Quaternion) => {
      const size = 1 + (SINK - 1) * smoother(a, SINK_AT);
      position.copy(pivot).addScaledVector(onward, smoother(a, AWAY)).sub(EYE).multiplyScalar(size).add(EYE);
      turn.identity();
      return size;
    };
    const dropAt = (a: number) => DROP_BY * smoother(a, DROP);

    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const laidFrom = (from: THREE.Vector3) =>
      Array.from({ length: TRAIL_POINTS + 1 }, (_, i): [number, number, number] => {
        const a = (i / TRAIL_POINTS) * AWAY[1];
        const size = place(a, p, q);
        const t = from.clone().multiplyScalar(size).applyQuaternion(q).add(p);
        return [t.x, t.y + dropAt(a), t.z];
      });
    const trail = laidFrom(arm);
    const finTrail = laidFrom(posed.toWorld(AT, FIN_TIP.clone(), new THREE.Vector3()).sub(pivot));

    const update = (a: number, v: number, e: number) => {
      const size = place(a, outer.position, outer.quaternion);
      outer.scale.setScalar(size);
      outer.visible = a < AWAY[1];
      left.position.y = -dropAt(a);
      lift.current = liftHorizon(RISE * smoother(a, DROP) + canopyLift * exitOpen(e));
      laid.current = THREE.MathUtils.clamp(a / AWAY[1], 0, 1);
      reeled.current = smoother(a, [AWAY[1], REELED]);
      wash.current = 1 - THREE.MathUtils.smoothstep(a, 0.02, 0.12);

      const covered = a >= COVER[1];
      scenery.visible = left.visible = !covered;
      const closed = Math.max(v, exitClose(e));
      const parting = THREE.MathUtils.clamp((a - PART[0]) / (PART[1] - PART[0]), 0, 1) * (1 - closed);
      part.current = covered ? Math.max(1e-4, parting) : 0;
    };

    const axis = new THREE.Vector3();
    const knock = new THREE.Quaternion();
    const before = new THREE.Vector3();
    const shake = (t: number) => {
      const size = outer.scale.x;
      before.copy(outer.position);
      outer.position.x += SHAKE * size * 0.4 * (Math.sin(t * 1.1 + 1.3) * 0.7 + Math.sin(t * 5.3) * 0.3);
      outer.position.y += SHAKE * size * (Math.sin(t * 1.7) * 0.55 + Math.sin(t * 4.1 + 0.7) * 0.3 + Math.sin(t * 9.7 + 2) * 0.15);
      axis.set(Math.sin(t * 0.9), 0.3 * Math.sin(t * 1.3 + 2), 1).normalize();
      outer.quaternion.premultiply(knock.setFromAxisAngle(axis, SHAKE_TURN * (Math.sin(t * 2.3 + 0.4) * 0.6 + Math.sin(t * 6.1) * 0.4)));
      rocked.quaternion.copy(knock);
      rocked.position.copy(left.position).sub(before).applyQuaternion(knock).add(outer.position).sub(left.position);
      follow.copy(tail).applyQuaternion(knock).add(rocked.position).sub(tail);
    };

    const nose = posed.toWorld(AT, NOSE_TIP.clone(), new THREE.Vector3());
    const seenAt = new THREE.Vector3();
    const showNose = (camera: THREE.Camera, width: number, height: number) => {
      inner.updateWorldMatrix(true, false);
      seenAt.copy(nose).applyMatrix4(inner.matrixWorld).project(camera);
      placeHeroNose(((seenAt.x + 1) / 2) * width, ((1 - seenAt.y) / 2) * height, outer.visible && Math.abs(seenAt.x) < 1.2 && Math.abs(seenAt.y) < 1.2);
    };
    return { outer, inner, left, rocked, follow, scenery, trail, finTrail, update, shake, showNose };
  }, [path, pose, aspect, height, deck.bottom]);

  const calm = useMemo(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  useFrame(({ clock, camera, size }) => {
    if (!away) return;
    flight.update(THREE.MathUtils.clamp(away.current ?? 0, 0, 1), veil?.current ?? 0, story.q);
    if (!calm) flight.shake(clock.elapsedTime);
    flight.showNose(camera as unknown as THREE.Camera, size.width, size.height);
  }, -1);

  return (
    <>
      <Sky progress={still} gone={part} />
      {away && <SkyClouds progress={still} layers={deck.layers} part={part} lift={lift} />}
      <primitive object={flight.scenery}>
        <SkyClouds progress={still} layers={CLOUDS} lift={lift} />
      </primitive>
      <primitive object={flight.left}>
        <SkyWind patches={WIND} />
        <primitive object={flight.rocked}>
          <Ribbon points={strand} width={0.16} widthAt={strandWidth} facing="camera" reveal={end} hold={HOLD} fade={FADE} order={TRAIL_ORDER} alive={!!away} />
          {away && <Ribbon points={flight.finTrail} width={FIN_TRAIL_WIDTH} widthAt={trailWidthAt} facing="camera" reveal={laid} reel={reeled} order={TRAIL_ORDER} solid />}
          {away && <Ribbon points={flight.trail} width={TRAIL_WIDTH} widthAt={trailWidthAt} facing="camera" reveal={laid} reel={reeled} order={TRAIL_ORDER} solid />}
        </primitive>
        <Ribbon points={ribbon} width={WIDTH} widthAt={widthAt} facing="camera" reveal={end} hold={HOLD} fade={FADE} order={TRAIL_ORDER} alive={!!away} follow={flight.follow} />
        {strands.map((points, i) => (
          <Ribbon key={i} points={points} width={STRANDS[i].width} widthAt={strandLineWidth} facing="camera" reveal={end} hold={HOLD} fade={FADE} order={TRAIL_ORDER} alive={!!away} />
        ))}
      </primitive>
      <Poster clear={poster} />
      <primitive object={flight.outer}>
        <primitive object={flight.inner}>
          <EngineWash points={path} at={AT} strength={wash} {...pose} />
          <Airliner points={path} progress={at} gear={gear} cutaway="side" {...pose} />
          <WindStreaks points={path} progress={at} count={24} spread={3.8} {...pose} />
        </primitive>
      </primitive>
    </>
  );
}
