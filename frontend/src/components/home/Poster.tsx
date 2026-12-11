"use client";

// The poster's lettering, drawn inside the 3D scene so the plane and its
// trails pass in front of it like in the concept:
//
// - the giant "contrail" wordmark, low in the sky just behind the plane;
// - "GO FURTHER" to the right of it, above the nose (landscape only: on
//   portrait windows the page sets it in HTML at the top, see HomeStory.tsx).
//
// Both are canvas textures of the display font on planes at a real depth,
// in front of every cloud layer. They are cream over the sky and turn navy
// wherever a cloud drifts behind them: each pixel reads the colour already
// drawn behind it (the sky and the clouds) and switches on how blue it is.
// Over a cloud the navy letters also get a cream outline, which keeps them
// apart from the cloud's dark hatching. Each canvas carries the letters in
// red and the outline around them in green, so one texture gives both.
//
// `clear` (0..1, read every frame) takes them away as the story starts: they
// lift and fade.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, type RefObject } from "react";
import { color, float, mix, smoothstep, texture, uniform, viewportSharedTexture } from "three/tsl";
import * as THREE from "three/webgpu";
import { FRAME_ASPECT, FRAME_FOV } from "@/components/scene/framing";
import { isLowEnd } from "@/components/scene/perfTier";
import { TAG } from "./story";

const TAN = Math.tan(THREE.MathUtils.degToRad(FRAME_FOV / 2));
const CAMERA_Z = 12;

const CREAM = "#F3E6D3";
const NAVY = "#232A4D";
// How blue the colour behind a pixel is (blue minus red): the poster sky is
// well above OVER_SKY, cream and lavender clouds below OVER_CLOUD. Works the
// same whether the copy of the frame is linear or sRGB
const OVER_CLOUD = 0.18;
const OVER_SKY = 0.3;
// Both lie at this depth: behind the plane (its far wingtip is near z 0), in
// front of the nearest clouds (z −4)
const TEXT_Z = -3;
// Outline over clouds, as a share of the letter size (stroke width; half of
// it shows outside the letters)
const OUTLINE = 0.13;
const FILL_INK = "rgb(255,0,0)";
const OUTLINE_INK = "rgb(0,255,0)";

// Forward lean of the letters (shear; Poppins' italic is an oblique, so a
// shear of the upright weight is the same shape and needs no extra font)
const SLANT = 0.24;

// ---- Wordmark ----
const WORD = "contrail";
// Centre in frame heights from the frame's centre (y up), width in frame
// heights, and tilt (radians, anticlockwise: rising to the right). Low enough
// that the plane's fin, wing and cockpit overlap its lower edge
const WORD_AT: [number, number] = [-0.1, 0.12];
const WORD_WIDTH = 0.98;
const WORD_TILT = 0.1;
// How far it lifts (frame heights) as it clears
const WORD_LIFT = 0.22;
// Portrait and narrow windows (the same breakpoint as the page's stacked hero
// layout in HomeStory.tsx) only see a middle strip of the frame: there the
// word is centred and fitted to that strip's width
const NARROW = 5 / 4;
const NARROW_FILL = 0.9;
const NARROW_Y = 0.12;

// ---- Go further ----
// Placed by TAG (story.ts), shared with the page's hidden copy
const TAG_LINES = ["GO", "FURTHER"];

type PosterProps = {
  /** 0 the poster as in the concept → 1 cleared away */
  clear?: RefObject<number>;
};

// A plane carrying a canvas of lettering, cream over the sky and navy over clouds.
// On low-end GPUs, skips viewportSharedTexture() (which forces a mid-frame
// framebuffer resolve/copy every frame) and uses a subtle navy outline so the
// cream letters stay legible over both sky and clouds.
function lettering(width: number, height: number, name: string, lowEnd: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const map = new THREE.CanvasTexture(canvas);
  // data, not colour: red and green mark the letters and the outline
  map.colorSpace = THREE.NoColorSpace;
  map.anisotropy = lowEnd ? 1 : 4;
  const opacity = uniform(0);
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  material.name = name;
  const tex = texture(map);
  // red: the letters, green: the outline (they share their antialiased edge)
  const fill = tex.r;
  if (lowEnd) {
    material.colorNode = mix(color(NAVY), color(CREAM), smoothstep(float(0.35), float(0.65), fill));
    material.opacityNode = tex.a.mul(fill.add(tex.g.mul(0.65))).mul(opacity);
  } else {
    const behind = viewportSharedTexture().rgb;
    const overCloud = smoothstep(OVER_SKY, OVER_CLOUD, behind.b.sub(behind.r));
    material.colorNode = mix(color(CREAM), mix(color(CREAM), color(NAVY), overCloud), smoothstep(float(0.35), float(0.65), fill));
    material.opacityNode = tex.a.mul(fill.add(tex.g.mul(overCloud))).mul(opacity);
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  // After every cloud layer (the nearest is −1), before the trails
  mesh.renderOrder = -0.8;
  const dispose = () => {
    map.dispose();
    material.dispose();
    mesh.geometry.dispose();
  };
  return { canvas, map, opacity, mesh, dispose };
}

type Pen = CanvasRenderingContext2D & { letterSpacing?: string };

// Outline (green) first, then the letters (red) over it
function ink(g: Pen, size: number, stroke: () => void, fill: () => void) {
  g.lineJoin = "round";
  g.lineWidth = size * OUTLINE;
  g.strokeStyle = OUTLINE_INK;
  stroke();
  g.fillStyle = FILL_INK;
  fill();
}

export default function Poster({ clear }: PosterProps) {
  const parts = useMemo(() => {
    const lowEnd = isLowEnd();
    const unit = 2 * TAN * (CAMERA_Z - TEXT_Z);

    // Wordmark, centred on its plane
    const word = lettering(lowEnd ? 1024 : 2048, lowEnd ? 280 : 560, "wordmark", lowEnd);
    const wordRatio = word.canvas.height / word.canvas.width;
    const drawWord = (family: string) => {
      const { canvas } = word;
      const g = canvas.getContext("2d") as Pen | null;
      if (!g) return;
      g.clearRect(0, 0, canvas.width, canvas.height);
      g.textAlign = "center";
      g.textBaseline = "alphabetic";
      // Fit the word to the canvas width
      let size = 440;
      g.font = `800 ${size}px ${family}`;
      size *= (canvas.width * 0.84) / g.measureText(WORD).width;
      g.font = `800 ${size}px ${family}`;
      // Tight, like a logotype
      g.letterSpacing = `${-0.035 * size}px`;
      const m = g.measureText(WORD);
      const base = canvas.height / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
      g.setTransform(1, 0, -SLANT, 1, SLANT * base, 0);
      ink(g, size, () => g.strokeText(WORD, canvas.width / 2, base), () => g.fillText(WORD, canvas.width / 2, base));
      g.setTransform(1, 0, 0, 1, 0, 0);
      word.map.needsUpdate = true;
    };

    // Go further: two lines set like the page's CSS (line height 0.9), its
    // plane's origin on the top-left corner of the first line box
    const FONT = lowEnd ? 110 : 200;
    // room for the outline round the edge of the text box
    const PAD = Math.ceil(FONT * OUTLINE);
    const tag = lettering(Math.round((lowEnd ? 605 : 1100) + 2 * PAD), Math.round(FONT * 2.05) + 2 * PAD, "fly-further", lowEnd);
    tag.mesh.geometry.translate(0.5 - PAD / tag.canvas.width, -0.5 + PAD / tag.canvas.height, 0);
    const drawTag = (family: string) => {
      const { canvas } = tag;
      const g = canvas.getContext("2d") as Pen | null;
      if (!g) return;
      g.clearRect(0, 0, canvas.width, canvas.height);
      g.textAlign = "left";
      g.textBaseline = "alphabetic";
      g.font = `800 ${FONT}px ${family}`;
      g.letterSpacing = `${-0.01 * FONT}px`;
      TAG_LINES.forEach((line, i) => {
        // Poppins' baseline sits about 0.8 em down a 0.9 em line box
        const base = PAD + FONT * (0.8 + 0.9 * i);
        g.setTransform(1, 0, -SLANT, 1, SLANT * base, 0);
        ink(g, FONT, () => g.strokeText(line, PAD, base), () => g.fillText(line, PAD, base));
      });
      g.setTransform(1, 0, 0, 1, 0, 0);
      tag.map.needsUpdate = true;
    };

    // Hidden until the font is in, so it never shows in a fallback face
    const font = { ready: false };
    const update = (c: number, aspect: number) => {
      const k = THREE.MathUtils.smootherstep(c, 0, 1);
      const narrow = aspect < NARROW;
      const shown = font.ready ? 1 - k : 0;

      // (on a narrow window the frame's full height shows, and `aspect` frame heights of its width)
      const width = narrow ? Math.min(WORD_WIDTH, aspect * NARROW_FILL) : WORD_WIDTH;
      const [x, y] = narrow ? [0, NARROW_Y] : WORD_AT;
      word.mesh.scale.set(width * unit, width * wordRatio * unit, 1);
      word.mesh.rotation.z = narrow ? WORD_TILT * 0.6 : WORD_TILT;
      word.mesh.position.set(x * unit, (y + WORD_LIFT * k) * unit, TEXT_Z);
      word.opacity.value = shown;
      word.mesh.visible = shown > 0.001;

      // Frame heights per canvas pixel, from the letter size (share of the frame's width)
      const px = (TAG.size * FRAME_ASPECT) / FONT;
      tag.mesh.scale.set(tag.canvas.width * px * unit, tag.canvas.height * px * unit, 1);
      tag.mesh.rotation.z = THREE.MathUtils.degToRad(TAG.tilt);
      tag.mesh.position.set(
        (TAG.left - 0.5) * FRAME_ASPECT * unit,
        (0.5 - TAG.top + WORD_LIFT * 0.5 * k) * unit,
        TEXT_Z,
      );
      tag.opacity.value = narrow ? 0 : shown;
      tag.mesh.visible = !narrow && shown > 0.001;
    };
    const setReady = (family: string) => {
      drawWord(family);
      drawTag(family);
      font.ready = true;
    };
    const dispose = () => {
      word.dispose();
      tag.dispose();
    };
    return { word: word.mesh, tag: tag.mesh, update, setReady, dispose };
  }, []);

  useEffect(() => {
    let live = true;
    // The display font (Poppins) comes from next/font as a CSS variable on <html>
    const family =
      getComputedStyle(document.documentElement).getPropertyValue("--font-poppins").trim() || "sans-serif";
    document.fonts
      .load(`800 120px ${family}`, WORD)
      .catch(() => undefined)
      .then(() => live && parts.setReady(family));
    return () => {
      live = false;
      parts.dispose();
    };
  }, [parts]);

  useFrame(({ size }) => parts.update(clear?.current ?? 0, size.width / Math.max(1, size.height)));

  return (
    <>
      <primitive object={parts.word} />
      <primitive object={parts.tag} />
    </>
  );
}
