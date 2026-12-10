"use client";

// One aircraft lives above the map as it flies and as its cabin opens. The
// story's WebGPU renderer can draw this scene into the map's canvas. WebGL
// uses its own renderer, with the same scene and frame update.
import { createPortal, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three/webgpu";
import Airliner from "@/components/scene/Airliner";
import Stage from "@/components/scene/Stage";
import { makeMapFlight } from "./mapFlight";
import { cabinMotion, mapPlane, setPlaneHost, usePlaneHost, type MapPlaneFrame } from "./mapPlaneState";

export default function MapPlane({ on }: { on: boolean }) {
  const host = usePlaneHost();
  return (
    <div
      ref={(el) => {
        mapPlane.box = el;
        if (el) el.style.opacity = String(mapPlane.alpha);
      }}
      aria-hidden
      className="pointer-events-none absolute inset-0 z-[1] data-[cabin]:z-[3]"
      style={{ visibility: on ? "visible" : "hidden" }}
    >
      {host === "story" && (
        <canvas
          ref={(el) => {
            mapPlane.canvas = el;
          }}
          className="block size-full"
        />
      )}
      {host === "own" && (
        <Stage orthographic paused style={{ pointerEvents: "none" }} camera={{ near: 1, far: 4000 }}>
          <Suspense fallback={null}>
            <MapAircraft />
          </Suspense>
        </Stage>
      )}
    </div>
  );
}

export function StoryMapPlane() {
  const gl = useThree((state) => state.gl) as unknown as THREE.WebGPURenderer;
  const webgpu = !!(gl.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend;
  const scene = useMemo(() => new THREE.Scene(), []);
  const camera = useMemo(() => new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 4000), []);

  useEffect(() => {
    setPlaneHost(webgpu ? "story" : "own");
  }, [webgpu]);

  if (!webgpu) return null;
  return createPortal(
    <Suspense fallback={null}>
      <MapAircraft shared />
    </Suspense>,
    scene as unknown as Parameters<typeof createPortal>[1],
    { camera: camera as unknown as NonNullable<Parameters<typeof createPortal>[2]>["camera"] },
  );
}

function MapAircraft({ shared = false }: { shared?: boolean }) {
  const gl = useThree((state) => state.gl) as unknown as THREE.WebGPURenderer;
  const scene = useThree((state) => state.scene) as unknown as THREE.Scene;
  const camera = useThree((state) => state.camera) as unknown as THREE.OrthographicCamera;
  const flight = useMemo(() => makeMapFlight(camera), [camera]);
  const gear = useRef(0);
  const modelFrame = useRef<((dt: number) => void) | null>(null);

  useEffect(() => {
    let gone = false;
    let target: THREE.CanvasTarget | null = null;
    let width = 0;
    let height = 0;
    let dpr = 0;
    const draw = (frame: MapPlaneFrame) => {
      const box = mapPlane.box;
      if (!box || !modelFrame.current) return false;
      const canvas = mapPlane.canvas;
      if (shared && !canvas) return false;
      box.style.opacity = String(mapPlane.alpha);
      box.toggleAttribute("data-cabin", cabinMotion.amount > 0);
      if (mapPlane.alpha <= 0.01 || mapPlane.length <= 0) return true;

      flight.pose(frame);
      modelFrame.current(frame.dt);
      if (shared && canvas && target?.domElement !== canvas) {
        target?.dispose();
        target = new THREE.CanvasTarget(canvas);
        width = 0;
      }

      const previous = gl.getCanvasTarget();
      if (target) gl.setCanvasTarget(target);
      try {
        // The active target's resize listener rebuilds its WebGPU attachments.
        if (width !== frame.width || height !== frame.height || dpr !== frame.dpr) {
          gl.setDrawingBufferSize(frame.width, frame.height, frame.dpr);
          ({ width, height, dpr } = frame);
        }
        gl.render(scene, camera);
      } catch {
        return false;
      } finally {
        if (target) gl.setCanvasTarget(previous);
      }
      return true;
    };

    // Link the closed shell before the map switches over from its flat plane.
    flight.prepareCamera();
    modelFrame.current?.(0);
    void gl.compileAsync(scene, camera).catch(() => undefined).then(() => {
      if (!gone) mapPlane.draw = draw;
    });
    return () => {
      gone = true;
      if (mapPlane.draw === draw) mapPlane.draw = null;
      target?.dispose();
    };
  }, [camera, flight, gl, scene, shared]);

  return (
    <primitive object={flight.turned}>
      <primitive object={flight.centred}>
        <Airliner scale={1} gear={gear} inkNow={flight.ink} cutaway="top" topView={flight.topView} frameRef={modelFrame} />
      </primitive>
    </primitive>
  );
}
