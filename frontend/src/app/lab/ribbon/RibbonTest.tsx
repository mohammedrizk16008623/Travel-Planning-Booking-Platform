"use client";

// Test page for the hero, held still (no scroll): the WebGPU stage and the
// hero shot (components/home/HeroShot.tsx), with URL overrides for lining the
// plane up against the concept.
import { Suspense, useRef, useState } from "react";
import HeroShot, { PATH, POSE } from "@/components/home/HeroShot";
import type { FlightOptions } from "@/components/scene/flight";
import Frame from "@/components/scene/Frame";
import Stage, { type Backend } from "@/components/scene/Stage";

// Lab only: ?pose=yaw,pitch,bank,scale[,view] overrides the pose, for lining the
// plane up against the concept
function readPose(): FlightOptions {
  if (typeof window === "undefined") return POSE;
  const raw = new URLSearchParams(window.location.search).get("pose");
  if (!raw) return POSE;
  const [yaw, pitch, bank, scale, view = 0] = raw.split(",").map(Number);
  return { ...POSE, yaw, pitch, bank, scale, view };
}

// Lab only: ?shift=dx,dy,dz moves the whole path
function readPath(): [number, number, number][] {
  if (typeof window === "undefined") return PATH;
  const raw = new URLSearchParams(window.location.search).get("shift");
  if (!raw) return PATH;
  const [dx, dy, dz] = raw.split(",").map(Number);
  return PATH.map(([x, y, z]) => [x + dx, y + dy, z + dz]);
}

// Lab only: ?gear=0..1 lowers the landing gear (stowed in the hero)
function readGear(): number {
  if (typeof window === "undefined") return 0;
  return Number(new URLSearchParams(window.location.search).get("gear") ?? 0);
}

export default function RibbonTest() {
  // Canvas children only render in the browser, so reading the URL here is safe
  const [pose] = useState(readPose);
  const [path] = useState(readPath);
  const [lowered] = useState(readGear);
  const gear = useRef(lowered);
  const [backend, setBackend] = useState<Backend | "starting…">("starting…");

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#3F7DB8]">
      <Stage camera={{ fov: 40, position: [0, 0, 12] }} onBackend={setBackend}>
        <Frame />
        <Suspense fallback={null}>
          <HeroShot pose={pose} path={path} gear={gear} />
        </Suspense>
      </Stage>
      <p data-testid="backend" className="absolute left-4 top-4 font-mono text-sm text-white/80">
        {backend} · hero
      </p>
    </div>
  );
}
