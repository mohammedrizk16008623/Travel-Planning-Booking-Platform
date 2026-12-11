"use client";

// The hero's liquid sky (scene/Sky.tsx) for the long sky under it
// (FeaturedSky.tsx): slow marbled bands of the sky's own tones with a thin
// pale line where two meet, drifting, and the pointer stirs them (a short wake
// of points follows it and drags the bands along). Same constants as the hero,
// in the same units (screen heights), so the two read as one sky; the colours
// run from the hero's blue down to the warm yellow at the bottom.
//
// Plain WebGL2, one full-screen pass. The canvas is the size of the window and
// sticks while the sky scrolls past, drawing only the part that is on screen.
// Without WebGL the CSS gradient behind it (FeaturedSky.css) shows instead.
import { useEffect, useRef } from "react";
import { getPerfTier } from "@/components/scene/perfTier";
import { story } from "./story";
import { viewShift } from "./viewShift";

// Down the whole sky (0 top, 1 bottom), sRGB: the hero's blues (skyLook.ts),
// then into the yellow
export const SKY_STOPS: [number, string][] = [
  [0, "#2F65A7"],
  [0.2, "#4C88C3"],
  [0.46, "#9DBEDF"],
  [0.6, "#D3E7F2"],
  [0.82, "#FFF2C5"],
  [1, "#F4E1AA"],
];

// As in Sky.tsx
const BANDS = 7;
const BAND_STEP = 0.04;
const BAND_LINE = 0.09;
const FLOW = 0.035;
const WAKE = 6;
const WAKE_REACH = 0.17;
const WAKE_PUSH = 0.75;
const WAKE_FOLLOW = [7, 4.5];
const GRAIN = 0.025;

const linear = (hex: string) =>
  [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });

const VERTEX = `#version 300 es
in vec2 corner;
void main() { gl_Position = vec4(corner, 0.0, 1.0); }`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 view;      // canvas size, css px
uniform float dpr;
uniform float top;      // canvas top below the sky's top, css px
uniform float skyHeight;
uniform float unit;     // css px per screen height
uniform float time;
uniform vec2 look;      // the landing scene's view turn and shake, css px (viewShift.ts)
uniform vec4 wake[${WAKE}];
uniform vec3 stops[${SKY_STOPS.length}];
uniform float stopsAt[${SKY_STOPS.length}];
out vec4 color;

// 3D simplex noise (Ashima Arts / Stefan Gustavson, MIT)
vec4 permute(vec4 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + 2.0 * C.xxx;
  vec3 x3 = x0 - 1.0 + 3.0 * C.xxx;
  i = mod(i, 289.0);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 1.0 / 7.0;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

vec3 skyAt(float t) {
  vec3 c = stops[0];
  for (int i = 1; i < ${SKY_STOPS.length}; i++) c = mix(c, stops[i], smoothstep(stopsAt[i - 1], stopsAt[i], t));
  return c;
}

vec3 encode(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec2 css = vec2(gl_FragCoord.x, view.y * dpr - gl_FragCoord.y) / dpr - look;
  float down = top + css.y;
  // Screen heights, y up, as the hero's sky works in
  vec2 at = vec2(css.x, -down) / unit;

  // The pointer's wake drags the place the marbling is read at
  vec2 drag = vec2(0.0);
  for (int i = 0; i < ${WAKE}; i++) {
    vec2 d = at - wake[i].xy;
    drag += wake[i].zw * exp(-dot(d, d) / ${(WAKE_REACH * WAKE_REACH).toFixed(4)});
  }
  vec2 stirred = at - drag * ${WAKE_PUSH.toFixed(2)};

  // Marbling: noise read through a slowly flowing warp of itself
  float t = time * ${FLOW.toFixed(3)};
  vec2 warp = vec2(snoise(vec3(stirred * 1.4, t)), snoise(vec3(stirred * 1.4 + 7.3, t + 3.1)));
  float marble = snoise(vec3(stirred * vec2(0.8, 1.5) + warp * 0.55 + vec2(t * 0.6, 0.0), t * 0.7));
  float wave = sin(marble * ${(BANDS * Math.PI).toFixed(5)});
  // Calm low down, where the sky meets the airport's ground and the footer
  float depth = 1.0 - smoothstep(0.6, 0.76, down / skyHeight);
  float band = (smoothstep(-0.25, 0.25, wave) - 0.5) * ${BAND_STEP.toFixed(3)} * depth;
  float line = (1.0 - smoothstep(0.0, 0.14, abs(wave))) * ${BAND_LINE.toFixed(3)} * depth;

  // The gradient, stepped a little from band to band and bent by the pointer
  float shifted = down / unit - band + drag.y * 0.35 * depth;
  vec3 sky = skyAt(shifted * unit / skyHeight) * (1.0 + line);

  float grain = (fract(sin(gl_FragCoord.x + gl_FragCoord.y * 1789.13) * 43758.5453) - 0.5) * ${GRAIN.toFixed(3)};
  color = vec4(encode(sky) * (1.0 + grain), 1.0);
}`;

export default function LiquidSky() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const tier = getPerfTier();
    const canvas = canvasRef.current;
    const sky = canvas?.parentElement;
    if (!canvas || !sky) return;
    // Ultra-low-end devices skip spinning up an extra WebGL2 context and use
    // FeaturedSky.css's matching gradient backdrop directly.
    if (tier === "low") {
      canvas.style.display = "none";
      return;
    }
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
    if (!gl) return;
    // The marbling bands are smooth and low-frequency, so rendering at 0.5x–0.75x
    // CSS resolution cuts fragment work 4x–9x with visually identical waves.
    const maxDpr = tier === "medium" ? 0.5 : 0.75;

    const shader = (type: number, source: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      return s;
    };
    const program = gl.createProgram()!;
    try {
      gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "link");
    } catch (error) {
      console.warn("LiquidSky: falling back to the CSS sky", error);
      return;
    }
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, "corner");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    const u = (name: string) => gl.getUniformLocation(program, name);
    const where = {
      view: u("view"), dpr: u("dpr"), top: u("top"), skyHeight: u("skyHeight"),
      unit: u("unit"), time: u("time"), wake: u("wake"), look: u("look"),
    };
    gl.uniform3fv(u("stops"), SKY_STOPS.flatMap(([, hex]) => linear(hex)));
    gl.uniform1fv(u("stopsAt"), SKY_STOPS.map(([at]) => at));

    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const chain = Array.from({ length: WAKE }, () => ({ x: 0, y: 0 }));
    const wake = new Float32Array(WAKE * 4);
    let pointer: { x: number; y: number } | null = null;
    let begun = false;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "touch") pointer = { x: e.clientX, y: e.clientY };
    };

    let frame = 0;
    let shown = false;
    let last = performance.now();
    let layoutDirty = true;
    let boxW = 0;
    let boxH = 0;
    let skyDocTop = 0;
    let skyLeft = 0;
    let skyHeight = 0;
    let unit = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const measure = () => {
      layoutDirty = false;
      dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      unit = window.innerHeight;
      const box = canvas.getBoundingClientRect();
      const skyBox = sky.getBoundingClientRect();
      boxW = box.width;
      boxH = box.height;
      skyDocTop = skyBox.top + window.scrollY;
      skyLeft = skyBox.left;
      skyHeight = skyBox.height;
      const width = Math.round(boxW * dpr);
      const height = Math.round(boxH * dpr);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
    };
    // On the home page the sky only shows once the story's clouds have parted;
    // anywhere else (SkyBackdrop.tsx) there is no story, so it always shows
    const inStory = document.querySelector(".story") !== null;
    const uncovered = () => !inStory || story.q >= 0.42;
    const draw = (now: number) => {
      frame = 0;
      if (!shown || !uncovered()) return;
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      if (layoutDirty) measure();
      const skyTop = skyDocTop - window.scrollY;
      const top = Math.min(Math.max(0, -skyTop), Math.max(0, skyHeight - boxH));

      // The wake, in the same frame as the shader: screen heights from the
      // sky's top left, y up
      const target = !calm && pointer ? { x: (pointer.x - skyLeft) / unit, y: -(pointer.y - skyTop) / unit } : null;
      if (target && !begun) {
        begun = true;
        chain.forEach((c) => Object.assign(c, target));
      }
      chain.forEach((c, i) => {
        const to = i === 0 ? (target ?? c) : chain[i - 1];
        const k = 1 - Math.exp(-WAKE_FOLLOW[i === 0 ? 0 : 1] * dt);
        const lagX = to.x - c.x;
        const lagY = to.y - c.y;
        c.x += lagX * k;
        c.y += lagY * k;
        wake.set([c.x, c.y, lagX, lagY], i * 4);
      });

      gl.uniform2f(where.view, boxW, boxH);
      gl.uniform1f(where.dpr, dpr);
      gl.uniform1f(where.top, top);
      gl.uniform1f(where.skyHeight, skyHeight);
      gl.uniform1f(where.unit, unit);
      gl.uniform1f(where.time, calm ? 0 : now / 1000);
      gl.uniform2f(where.look, viewShift.x, viewShift.y);
      gl.uniform4fv(where.wake, wake);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (shown && uncovered() && !calm) frame = requestAnimationFrame(draw);
    };
    const request = () => {
      if (!frame && shown && uncovered()) {
        last = performance.now();
        frame = requestAnimationFrame(draw);
      }
    };
    const onResize = () => {
      layoutDirty = true;
      request();
    };

    const watch = new IntersectionObserver(([entry]) => {
      shown = entry.isIntersecting;
      if (shown) {
        layoutDirty = true;
        request();
      }
    });
    watch.observe(sky);
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(sky);
    resizeObserver.observe(canvas);
    window.addEventListener("pointermove", move, { passive: true });
    // Scroll uses cached skyDocTop - scrollY (zero getBoundingClientRect calls)
    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });

    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("scroll", request);
      window.removeEventListener("resize", onResize);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden className="home-sky-liquid" />;
}
