"use client";

// The site's WebGPU canvas. React Three Fiber 9 creates three's WebGPURenderer,
// which falls back to WebGL2 where WebGPU is missing. Add `?webgl` to the URL
// to force the fallback for testing.
//
// The async renderer factory and the "hold the frameloop until init()" step are
// adapted from BertovDev/cursor-shader-trail (MIT, (c) BertovDev),
// components/webgpu/webgpu-scene.tsx.
import { Canvas, extend, type CanvasProps } from "@react-three/fiber";
import { useState, type ReactNode } from "react";
import type { WebGLRenderer } from "three";
import * as THREE from "three/webgpu";
import { getPerfTier } from "./perfTier";

// Let R3F build JSX elements from the WebGPU build of three (node materials etc.)
extend(THREE as unknown as Parameters<typeof extend>[0]);

export type Backend = "WebGPU" | "WebGL2 fallback";

type StageProps = Omit<CanvasProps, "gl" | "frameloop" | "children"> & {
  children: ReactNode;
  onBackend?: (backend: Backend) => void;
  /** Stop drawing (when the canvas is out of sight) */
  paused?: boolean;
};

export default function Stage({ children, onBackend, paused = false, ...canvasProps }: StageProps) {
  // Nothing renders until the renderer has finished init()
  const [frameloop, setFrameloop] = useState<"never" | "always">("never");
  const tier = getPerfTier();
  const defaultDpr: [number, number] | number = tier === "low" ? 1 : tier === "medium" ? [1, 1.5] : [1, 2];

  return (
    <Canvas
      flat
      dpr={defaultDpr}
      {...canvasProps}
      frameloop={paused ? "never" : frameloop}
      gl={async (props) => {
        const forceWebGL = new URLSearchParams(window.location.search).has("webgl");
        const renderer = new THREE.WebGPURenderer({
          canvas: props.canvas as HTMLCanvasElement,
          antialias: tier !== "low",
          alpha: true,
          powerPreference: tier === "low" ? "low-power" : undefined,
          forceWebGL,
        });
        await renderer.init();
        const backend = renderer.backend as { isWebGPUBackend?: boolean };
        onBackend?.(backend.isWebGPUBackend ? "WebGPU" : "WebGL2 fallback");
        setFrameloop("always");
        return renderer as unknown as WebGLRenderer;
      }}
    >
      {children}
    </Canvas>
  );
}
