"use client";

// The checkout's canvas: loads the kiosk and hands everything to kioskRig.ts.
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, type RefObject } from "react";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type * as THREE from "three/webgpu";
import Airliner from "@/components/scene/Airliner";
import Stage from "@/components/scene/Stage";
import { KIOSK_MODEL } from "./kioskShape";
import { makeKioskRig, type KioskLink } from "./kioskRig";

type Props = {
  link: RefObject<KioskLink>;
  host: RefObject<HTMLDivElement | null>;
  paused: boolean;
  /** Draw the airliner that lands outside the hall (KioskLink.plane) */
  plane?: boolean;
};

export default function KioskScene({ link, host, paused, plane = false }: Props) {
  return (
    // Sized by its layout box, not its box on screen: the flight booking's
    // terminal scales the whole room as it comes in (journey.css)
    <Stage
      paused={paused}
      camera={{ fov: 28, near: 0.1, far: 60, position: [1.4, 1, 3.6] }}
      resize={{ offsetSize: true }}
      style={{ pointerEvents: "none" }}
    >
      <Suspense fallback={null}>
        <Kiosk link={link} host={host} plane={plane} />
      </Suspense>
    </Stage>
  );
}

function Kiosk({ link, host, plane }: Omit<Props, "paused">) {
  const gltf = useLoader(GLTFLoader, KIOSK_MODEL);
  const rig = useMemo(() => makeKioskRig(gltf.scene as unknown as THREE.Object3D), [gltf]);
  const get = useThree((state) => state.get);

  useEffect(() => {
    const { gl, scene, camera } = get();
    // The stage is already mounted as checkout approaches. Prepare its
    // programs here so the first visible frame can use the linked shaders.
    void (gl as unknown as THREE.WebGPURenderer)
      .compileAsync(scene as unknown as THREE.Scene, camera as unknown as THREE.Camera)
      .catch(() => undefined);
  }, [get, rig]);

  useEffect(() => {
    rig.attach(link.current);
    link.current.onLive();
    return host.current ? rig.listen(host.current) : undefined;
  }, [rig, link, host]);

  useFrame((state, delta) => rig.frame(state, delta));
  return (
    <>
      <primitive object={rig.root} />
      {plane && (
        <primitive object={rig.plane}>
          <Suspense fallback={null}>
            <Airliner scale={1} gear={rig.gear} ink={rig.ink} />
          </Suspense>
        </primitive>
      )}
    </>
  );
}
