"use client";

// Hardware performance tier for adaptive GPU/CPU budgets across the home page's
// 3D scenes, shaders, and 2D maps.
//
// - "high":   modern desktop/laptop with WebGPU and ample cores/RAM
// - "medium": flagship mobile with WebGPU, or mid-range / WebGL2 desktop
// - "low":    ultra-low-end PCs (<=4 cores or <=4 GB RAM), save-data mode, or
//             mobile/tablet devices on the WebGL2 fallback
//
// Override with `?perf=low`, `?perf=medium`, or `?perf=high` for testing.
export type PerfTier = "high" | "medium" | "low";

let cached: PerfTier | null = null;

export function getPerfTier(): PerfTier {
  if (typeof window === "undefined") return "high";
  if (cached) return cached;

  const override = new URLSearchParams(window.location.search).get("perf");
  if (override === "low" || override === "medium" || override === "high") {
    return (cached = override);
  }

  const nav = navigator as Navigator & {
    deviceMemory?: number;
    gpu?: unknown;
    connection?: { saveData?: boolean };
  };
  const forceWebGL = new URLSearchParams(window.location.search).has("webgl");
  const hasWebGPU = !forceWebGL && !!nav.gpu;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const cores = nav.hardwareConcurrency;
  const memory = nav.deviceMemory;
  const saveData = !!nav.connection?.saveData;

  if (
    saveData ||
    (memory !== undefined && memory <= 4) ||
    (cores !== undefined && cores <= 4) ||
    (coarse && !hasWebGPU) ||
    (coarse && memory !== undefined && memory <= 6)
  ) {
    return (cached = "low");
  }

  if (
    coarse ||
    !hasWebGPU ||
    (cores !== undefined && cores <= 8 && memory !== undefined && memory <= 8)
  ) {
    return (cached = "medium");
  }

  return (cached = "high");
}

export const isLowEnd = () => getPerfTier() === "low";
