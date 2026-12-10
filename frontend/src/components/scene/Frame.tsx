"use client";

// Keeps the camera on the fixed 16:9 frame (framing.ts) as the window changes
// shape. Put it inside the Stage.
import { useThree } from "@react-three/fiber";
import { useLayoutEffect } from "react";
import type { PerspectiveCamera } from "three";
import { fitFrame } from "./framing";

export default function Frame() {
  const get = useThree((s) => s.get);
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);

  useLayoutEffect(() => fitFrame(get().camera as PerspectiveCamera, width / height), [get, width, height]);

  return null;
}
