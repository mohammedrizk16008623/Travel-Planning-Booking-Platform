"use client";

// The suitcase that drops out of the airliner's cargo hatch on the home page
// (public/models/contrail-suitcase.glb, built in Blender by
// tools/suitcase/build_contrail_suitcase.py): the airliner's toon look
// (toon.ts), its two straps snapping off and its lid flying open, read every
// frame from refs so nothing re-renders.
import { useFrame, useLoader } from "@react-three/fiber";
import { useEffect, useMemo, type RefObject } from "react";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as THREE from "three/webgpu";
import { makeToon } from "./toon";

const SRC = "/models/contrail-suitcase.glb";
// The case is 0.74 m across and drawn big, so a thinner outline (model metres)
// and a finer painted texture than the airliner's
const INK_WIDTH = 0.009;
const GRAIN = 14;
// A snapped strap swings back off the case about its origin (at the back) and
// flies off: how far it turns (radians) and drops (model metres)
const STRAP_TURN = 2.2;
const STRAP_FLY = 0.9;

type SuitcaseProps = {
  /** The straps, 0 done up → 1 snapped and gone */
  snap?: RefObject<number>;
  /** The lid, 0 shut → 1 flung open (as exported) */
  lid?: RefObject<number>;
};

export default function Suitcase({ snap, lid }: SuitcaseProps) {
  const gltf = useLoader(GLTFLoader, SRC);

  const parts = useMemo(() => {
    const kit = makeToon({ ink: INK_WIDTH, grain: GRAIN });
    const model = gltf.scene.clone(true);
    kit.dress(model);
    const lidNode = model.getObjectByName("case_lid");
    const wide = lidNode?.rotation.x ?? 0;
    const straps = ["strap_R", "strap_L"].flatMap((name, i) => {
      const node = model.getObjectByName(name);
      return node ? [{ node, home: node.position.clone(), side: i ? -1 : 1 }] : [];
    });
    const update = (s: number, l: number) => {
      if (lidNode) lidNode.rotation.x = wide * THREE.MathUtils.smootherstep(l, 0, 1);
      for (const { node, home, side } of straps) {
        const k = THREE.MathUtils.smoothstep(s, 0, 1);
        node.rotation.x = STRAP_TURN * k;
        node.rotation.y = side * 0.4 * k;
        node.position.set(home.x + side * STRAP_FLY * 0.4 * k, home.y - STRAP_FLY * k * k, home.z + STRAP_FLY * 0.5 * k);
        node.visible = s < 0.98;
      }
    };
    update(0, 0);
    return { model, update, kit };
  }, [gltf]);

  useEffect(() => () => parts.kit.dispose(), [parts]);

  useFrame(() => {
    parts.update(THREE.MathUtils.clamp(snap?.current ?? 0, 0, 1), THREE.MathUtils.clamp(lid?.current ?? 0, 0, 1));
  });

  return <primitive object={parts.model} />;
}
