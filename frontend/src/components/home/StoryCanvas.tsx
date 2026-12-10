"use client";

// The home page's 3D canvas on its sticky stage. The cloud deck parts over
// #plan, closes for CityView, then lifts over #trips as the stage scrolls away.
//
// The canvas rests while the map is clear and once the canopy is offscreen.
import { useFrame } from "@react-three/fiber";
import { Suspense, useRef, useState } from "react";
import * as THREE from "three/webgpu";
import Frame from "@/components/scene/Frame";
import Stage from "@/components/scene/Stage";
import HeroShot from "./HeroShot";
import { StoryMapPlane } from "./MapPlane";
import { PART, POSTER_END, VEIL_CLOSE_MS, VEIL_OPEN_MS, story, unit } from "./story";
import { getTrip, useVeil } from "./trip";

const EASE = 4.5;
const SKY_FROM = 0.72;
const SKY_TO = 0.97;

type StoryCanvasProps = {
  rest: boolean;
  crossing: boolean;
  away: boolean;
};

export default function StoryCanvas({ rest, crossing, away }: StoryCanvasProps) {
  const [gone, setGone] = useState(false);
  // CityView wants the clouds, or they are still over it
  const veil = useVeil();
  const [veiled, setVeiled] = useState(false);
  const over = veil || veiled;

  const sky = useRef<HTMLDivElement>(null);
  const skyShown = useRef("0");
  const showSky = (opacity: number) => {
    const value = opacity.toFixed(3);
    if (!sky.current || value === skyShown.current) return;
    skyShown.current = value;
    sky.current.style.opacity = value;
  };

  const idle = away || (rest && gone && !over);
  return (
    <div
      className="pointer-events-none absolute inset-0"
      aria-hidden
      style={{ visibility: idle ? "hidden" : "visible", zIndex: crossing || over ? 6 : 1 }}
    >
      <div ref={sky} className="veil-sky absolute inset-0" style={{ opacity: 0 }} />
      <Stage camera={{ fov: 40, position: [0, 0, 12] }} paused={idle} style={{ pointerEvents: "none" }}>
        <Frame />
        <Suspense fallback={null}>
          <Shots onGone={setGone} onVeiled={setVeiled} onSky={showSky} />
        </Suspense>
        <StoryMapPlane />
      </Stage>
    </div>
  );
}

type ShotsProps = {
  onGone: (gone: boolean) => void;
  onVeiled: (veiled: boolean) => void;
  onSky: (opacity: number) => void;
};

function Shots({ onGone, onVeiled, onSky }: ShotsProps) {
  const eased = useRef(0);
  const poster = useRef(0);
  const gear = useRef(0);
  const gone = useRef(false);
  const closing = useRef(0);
  const veil = useRef(0);
  const veiled = useRef(false);
  const [calm] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  useFrame((_, dt) => {
    const step = Math.min(dt, 0.1);
    const gap = Math.abs(story.p - eased.current);
    eased.current = gap > 0.6 || gap < 1e-4 ? story.p : THREE.MathUtils.damp(eased.current, story.p, EASE, step);
    poster.current = unit(story.p / POSTER_END);
    const now = eased.current >= PART[1];
    if (now !== gone.current) onGone((gone.current = now));

    const want = getTrip().veil ? 1 : 0;
    const pace = (want ? VEIL_CLOSE_MS : VEIL_OPEN_MS) / 1000;
    closing.current = calm ? want : THREE.MathUtils.clamp(closing.current + Math.sign(want - closing.current) * (step / pace), 0, 1);
    veil.current = THREE.MathUtils.smoothstep(closing.current, 0, 1);
    onSky(THREE.MathUtils.smoothstep(closing.current, SKY_FROM, SKY_TO));
    const on = closing.current > 0;
    if (on !== veiled.current) onVeiled((veiled.current = on));
  }, -2);

  return <HeroShot away={eased} gear={gear} poster={poster} veil={veil} />;
}
