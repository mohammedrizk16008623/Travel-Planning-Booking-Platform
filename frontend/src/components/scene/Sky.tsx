"use client";

// The sky behind the hero, drawn as the scene's background
// (scene.backgroundNode: one full-screen pass behind everything), in screen
// space. Poster style, like reference/hero-direction.webp: a mostly flat blue
// with a gentle gradient, fine print grain, and the cloud horizon
// (sprites/horizon/horizon-band.webp) along the bottom in the same pass. Any
// warmth comes from how the clouds are lit, not from a rainbow sky.
//
// The colours (late-afternoon golden look) live in skyLook.ts.
//
// The blue is faintly liquid: slow marbled bands of the sky's own tones with
// a thin pale line where two meet, drifting, and the pointer stirs them (a
// short wake of points follows it and drags the bands along). It is kept
// faint, so the poster still reads as flat colour.
//
// The cloud horizon is three layers of the same painted band at different
// sizes and depths, drifting on their own and sliding with `progress` (0..1)
// as the plane flies, slower further back.
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { Fn, If, abs, exp, float, hash, mix, mx_noise_float, screenCoordinate, sign, sin, smoothstep, texture, uniform, vec2, vec3 } from "three/tsl";
import * as THREE from "three/webgpu";
import { FRAME_ASPECT, visible } from "./framing";
import { isLowEnd } from "./perfTier";
import { HORIZON, STOPS, gradeCloud, horizonLift, rgb, screenX, screenY, seaRise, skyAt } from "./skyLook";

export { HORIZON };

type SkyProps = {
  /** The flight's 0..1 progress, read every frame */
  progress: RefObject<number>;
  /** Progress where the scene starts */
  from?: number;
  /** Story only: above 0 the sky is not drawn and the canvas is see-through there */
  gone?: RefObject<number>;
  /** Optional, 0..1 read every frame: the cloud horizon opens from the
   * middle, its two halves sliding out of the left and right sides (the
   * front band quickest), as for a plane coming down through it */
  part?: RefObject<number>;
};

// The cloud shade under the nearest band
const UNDER_BAND = "#A39DCC";

// ---- The liquid sky ----
// Bands across a screen height, how far a band shifts the gradient (screen
// heights: the tone step between two bands), how bright the line between
// them is, and how fast it all drifts
const BANDS = 7;
const BAND_STEP = 0.04;
const BAND_LINE = 0.09;
const FLOW = 0.035;
// The pointer's wake: points chained behind it, each dragging the liquid by
// its lag within WAKE_REACH (screen heights), WAKE_PUSH of the way; how
// quickly the first follows the pointer and the rest each other (per second)
const WAKE = 6;
const WAKE_REACH = 0.17;
const WAKE_PUSH = 0.75;
const WAKE_FOLLOW = [7, 4.5];

// How far each half of the cloud horizon slides out when it opens (screen
// heights, at `part` 1), and where the soft edge of the gap starts (a share
// of the way out to its hard edge)
const PART_OPEN = 1.5;
const PART_EDGE = 0.6;

// Print grain strength
const GRAIN = 0.025;

// Cloud horizon: band height at layer scale 1 (screen heights; the cloud tops
// average ~77% of the image's height), image aspect, how far the front layer
// slides over the whole flight and drifts per second (in tiles)
const BAND_H = 0.275;
const BAND_ASPECT = 1605 / 243;
const BAND_SLIDE = 0.35;
const DRIFT = 0.006;
// Back to front: size, where the band's bottom sits (screen heights from the
// bottom), speed relative to the front, mirrored or not, a phase so the layers
// don't line up, and how much they fade into the horizon haze
const CLOUD_LAYERS = [
  { scale: 0.5, base: 0.165, speed: 0.35, flip: true, phase: 0.77, haze: 0.4 },
  { scale: 0.72, base: 0.08, speed: 0.6, flip: false, phase: 0.13, haze: 0.18 },
  { scale: 1, base: -0.05, speed: 1, flip: false, phase: 0.31, haze: 0 },
];

export default function Sky({ progress, from = 0, gone, part }: SkyProps) {
  const get = useThree((s) => s.get);
  const loaded = useLoader(THREE.TextureLoader, "/sprites/horizon/horizon-band.webp");
  // With reduced motion the clouds hold still apart from the scroll
  const still = useRef(false);
  useEffect(() => {
    still.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  const parts = useMemo(() => {
    const lowEnd = isLowEnd();
    const tex = loaded.clone();
    // Plain repeats show a seam; mirrored ones join cleanly
    tex.wrapS = THREE.MirroredRepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 1;

    const slide = uniform(0);
    const clock = uniform(0);
    const opened = uniform(0);
    // Screen coordinates in screen heights: x across, y up from the bottom
    const x = screenX();
    // Up from the horizon's resting place, which moves up as the story camera tilts down
    const y = screenY().sub(horizonLift);
    const height = y.sub(HORIZON);

    const wake = lowEnd ? [] : Array.from({ length: WAKE }, () => uniform(new THREE.Vector4(0, 0, 0, 0)));
    let sky: THREE.Node<"vec3">;
    if (lowEnd) {
      // On ultra-low-end GPUs skip the 3x 3D simplex noise + 6-point wake marbling
      // while keeping the exact golden-hour sky gradient and 3-layer cloud horizon.
      sky = skyAt(height);
    } else {
      // The liquid: the pointer's wake drags the place the marbling is read at
      const at = vec2(x, screenY());
      const drag = wake.reduce<THREE.Node<"vec2">>((sum, w) => {
        const d = at.sub(w.xy);
        return sum.add(w.zw.mul(exp(d.dot(d).div(-WAKE_REACH * WAKE_REACH))));
      }, vec2(0, 0));
      const stirred = vec2(x, y).sub(drag.mul(WAKE_PUSH));
      // Marbling: noise read through a slowly flowing warp of itself
      const t = clock.mul(FLOW);
      const warp = vec2(mx_noise_float(vec3(stirred.mul(1.4), t)), mx_noise_float(vec3(stirred.mul(1.4).add(7.3), t.add(3.1))));
      const marble = mx_noise_float(vec3(stirred.mul(vec2(0.8, 1.5)).add(warp.mul(0.55)).add(vec2(t.mul(0.6), 0)), t.mul(0.7)));
      const wave = sin(marble.mul(BANDS * Math.PI));
      // Not in the haze at the horizon
      const depth = smoothstep(0.03, 0.22, y.sub(HORIZON));
      const band = smoothstep(-0.25, 0.25, wave).sub(0.5).mul(BAND_STEP).mul(depth);
      const line = smoothstep(0.14, 0, abs(wave)).mul(BAND_LINE).mul(depth);

      // Smooth gradient up from the horizon, stepped a little from band to
      // band and bent where the pointer stirs it
      sky = Fn(() => {
        const out = vec3().toVar();
        // Below this point the original depth is zero, so the wake and all
        // three noise samples drop out of the gradient.
        If(height.greaterThan(0.03), () => {
          out.assign(skyAt(height.add(band).sub(drag.y.mul(0.35).mul(depth))).mul(line.add(1)));
        }).Else(() => { out.assign(skyAt(height)); });
        return out;
      })();
    }

    // Fine print grain, per pixel
    const grain = hash(screenCoordinate.x.add(screenCoordinate.y.mul(1789.13))).sub(0.5).mul(GRAIN);
    const backdrop = sky.mul(float(1).add(grain));

    // Cloud horizon in three layers, back to front: smaller, higher and
    // hazier further back. Each drifts on its own (time) and slides with the
    // flight (scroll), slower further back, so the cloud sea has depth and
    // keeps moving even when you stop scrolling
    const hazeColor = rgb(STOPS[1][1]);
    const node = CLOUD_LAYERS.reduce<THREE.Node<"vec3">>((col, layer) => {
      // As the plane comes down to the cloud tops, the sea grows taller and
      // climbs, the front layer most
      const rise = seaRise.mul(layer.speed);
      const bandH = rise.mul(1.6).add(1).mul(BAND_H * layer.scale);
      // Opening: each half slid out of its side, the gap between clear
      const fromMid = x.sub(FRAME_ASPECT / 2);
      const push = opened.mul(PART_OPEN * (0.55 + 0.45 * layer.speed));
      const kept = smoothstep(push.mul(PART_EDGE), push, abs(fromMid)).oneMinus().mul(smoothstep(0, 0.05, push)).oneMinus();
      const u = x
        .sub(sign(fromMid).mul(push))
        .div(bandH.mul(BAND_ASPECT))
        .mul(layer.flip ? -1 : 1)
        .add(slide.mul(layer.speed))
        .add(clock.mul(layer.speed * DRIFT))
        .add(layer.phase);
      const v = y.sub(rise.mul(0.22).add(layer.base)).div(bandH);
      const band = texture(tex, vec2(u, v));
      const painted = mix(col, gradeCloud(band.rgb, layer.haze, hazeColor), band.a.mul(kept));
      // Under the nearest band (seen when the story camera tilts down): cloud
      // shade, flat, rather than the picture's bottom edge drawn out
      return layer.haze === 0 ? mix(painted, rgb(UNDER_BAND), smoothstep(0.04, 0, v).mul(kept)) : painted;
    }, backdrop);
    // The wake follows the pointer (frame units, like screenX and screenY)
    const chain = Array.from({ length: WAKE }, () => ({ x: 0, y: 0 }));
    const wakeState = { begun: false };
    const stir = (pointer: { x: number; y: number } | null, dt: number) => {
      if (lowEnd) return;
      if (pointer && !wakeState.begun) {
        wakeState.begun = true;
        chain.forEach((c) => Object.assign(c, pointer));
      }
      chain.forEach((c, i) => {
        const to = i === 0 ? (pointer ?? c) : chain[i - 1];
        const k = 1 - Math.exp(-WAKE_FOLLOW[i === 0 ? 0 : 1] * dt);
        const lagX = to.x - c.x;
        const lagY = to.y - c.y;
        c.x += lagX * k;
        c.y += lagY * k;
        wake[i].value.set(c.x, c.y, lagX, lagY);
      });
    };
    const update = (r: number, seconds: number, apart: number) => {
      const k = Math.min(Math.max((r - from) / (1 - from), 0), 1);
      slide.value = k * BAND_SLIDE;
      clock.value = seconds;
      opened.value = apart;
    };
    return { node, update, stir, tex };
  }, [from, loaded]);

  useEffect(() => () => parts.tex.dispose(), [parts]);

  useEffect(() => {
    const scene = get().scene as unknown as THREE.Scene;
    const previous = scene.backgroundNode;
    scene.backgroundNode = parts.node;
    return () => {
      scene.backgroundNode = previous;
    };
  }, [get, parts]);

  // Where the pointer is over the window, in the sky's frame units
  const pointer = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (isLowEnd()) return;
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      pointer.current = {
        x: (e.clientX / window.innerWidth - 0.5) * (window.innerWidth / window.innerHeight) * visible.value + FRAME_ASPECT / 2,
        y: 0.5 + (0.5 - e.clientY / window.innerHeight) * visible.value,
      };
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, []);

  useFrame(({ clock, scene }, dt) => {
    parts.update(progress.current ?? 0, still.current ? 0 : clock.getElapsedTime(), part?.current ?? 0);
    parts.stir(still.current ? null : pointer.current, Math.min(dt, 0.1));
    const s = scene as unknown as THREE.Scene;
    const next = (gone?.current ?? 0) > 0 ? null : parts.node;
    if (s.backgroundNode !== next) s.backgroundNode = next;
  });

  return null;
}
