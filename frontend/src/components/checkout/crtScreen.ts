// The kiosk's old tube. What it shows is drawn small on a canvas (passArt.ts) and
// the glass does the rest: bowed picture, colour fringes, the parallel scan lines,
// bright streaks running left to right along them, a slow band rolling up with a
// tear in the picture, flicker, and light bleeding round the letters.
import { abs, clamp, color, dot, exp, float, floor, fract, fwidth, hash, length, max, min, mix, sin, smoothstep, texture, uniform, uv, vec2, vec3 } from "three/tsl";
import * as THREE from "three/webgpu";
import { SCREEN } from "./kioskShape";
import { drawScreen, SCREEN_PX, SCREEN_SHARP, type Fonts, type PassData, type ScreenForm, type ScreenState } from "./passArt";

const LINES = 118;
const REDRAW = 1 / 12;

export function makeCrt() {
  const canvas = document.createElement("canvas");
  canvas.width = SCREEN_PX.w * SCREEN_SHARP;
  canvas.height = SCREEN_PX.h * SCREEN_SHARP;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;

  const time = uniform(0);
  const live = uniform(1);
  // 0 the old tube in full, 1 calmer (setSoft): a fainter roll, finer fringes
  // and lines, fewer streaks and less shine, so text on it reads easily
  const soft = uniform(0);
  const loud = float(1).sub(soft.mul(0.75));

  const q = uv().sub(0.5);
  const bent = q.mul(float(1).add(dot(q, q).mul(0.2))).mul(0.96);
  const row = bent.y.add(0.5);

  // The band that rolls up the tube, shoving its rows sideways as it goes
  const gap = abs(fract(row.sub(time.mul(0.075)).add(0.5)).sub(0.5));
  const band = float(1).sub(smoothstep(0, 0.045, gap)).mul(live).mul(loud);
  const shove = sin(row.mul(120).add(time.mul(11))).mul(0.005).mul(band);
  const sway = sin(row.mul(15).add(time.mul(1.4))).mul(0.0011).mul(live);
  const at = bent.add(vec2(shove.add(sway), 0)).add(0.5);

  const spread = band.mul(0.005).add(loud.mul(0.0026));
  const r = texture(tex, at.add(vec2(spread, 0))).r;
  const g = texture(tex, at).g;
  const b = texture(tex, at.sub(vec2(spread, 0))).b;
  const picture = vec3(r, g, b);
  const bleed = texture(tex, at).level(float(4)).rgb.mul(0.26).add(texture(tex, at).level(float(6)).rgb.mul(0.14));

  // The parallel lines themselves, fading out before they get too fine to draw
  const lineAt = row.mul(LINES);
  const fine = float(1).sub(smoothstep(0.3, 0.62, fwidth(lineAt)));
  const line = sin(lineAt.mul(Math.PI * 2)).mul(0.5).add(0.5);
  const lines = mix(float(1), line.mul(0.62).add(0.52), fine.mul(loud));

  // Some rows carry a bright pulse from left to right, each at its own speed
  const id = floor(lineAt);
  const seed = hash(id.add(3.7));
  const lucky = smoothstep(0.72, 0.74, hash(id.mul(1.7).add(floor(time.mul(0.35).add(seed.mul(6))))));
  const head = fract(time.mul(seed.mul(0.32).add(0.16)).add(seed.mul(9)));
  const behind = fract(head.sub(at.x));
  const streak = exp(behind.mul(-7)).mul(lucky).mul(live).mul(loud);

  const flicker = sin(time.mul(71)).mul(0.012).add(sin(time.mul(13.7)).mul(0.012)).mul(live).add(1);
  const roll = sin(row.mul(5).sub(time.mul(0.9))).mul(0.035).mul(live).add(1);

  // The picture's rounded corners and the dimming towards them
  const box = abs(bent.mul(2)).sub(vec2(0.86, 0.84));
  const edge = length(max(box, vec2(0, 0))).add(min(max(box.x, box.y), float(0))).sub(0.1);
  const inside = float(1).sub(smoothstep(-0.012, 0.012, edge));
  const dim = float(1).sub(clamp(dot(q, q).mul(1.05), 0, 0.55));

  // One soft reflection on the glass
  const across = q.x.add(q.y.mul(0.8));
  const shine = smoothstep(0.34, 0.345, across).sub(smoothstep(0.43, 0.435, across)).add(smoothstep(0.46, 0.465, across).sub(smoothstep(0.485, 0.49, across))).mul(0.035).mul(loud);

  const lit = picture.mul(lines).add(bleed).add(color("#FF8FC2").mul(streak).mul(0.34)).mul(flicker).mul(roll).mul(dim);
  const material = new THREE.MeshBasicNodeMaterial();
  material.colorNode = mix(color("#57174C"), lit, inside).add(color("#FFE9F1").mul(shine));

  const geometry = new THREE.PlaneGeometry(SCREEN.w, SCREEN.h, 32, 26);
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const [x, y] = [pos.getX(i) / (SCREEN.w / 2), pos.getY(i) / (SCREEN.h / 2)];
    pos.setZ(i, 0.016 * (1 - x * x) * (1 - y * y));
  }
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(0, SCREEN.y + Math.sin(SCREEN.tilt) * 0.004, SCREEN.z + Math.cos(SCREEN.tilt) * 0.004);
  mesh.rotation.x = -SCREEN.tilt;

  let wait = 0;
  let shown = "";
  return {
    mesh,
    setSoft(on: boolean) {
      soft.value = on ? 1 : 0;
    },
    update(state: ScreenState, data: PassData, seconds: number, dt: number, progress: number, fonts: Fonts, calm: boolean, form: ScreenForm) {
      time.value = seconds;
      live.value = calm ? 0 : 1;
      wait -= dt;
      const now = `${state}|${data.seat}|${data.toCode}|${form.name}|${form.focus}|${form.hover}|${form.total}|${form.hold}|${form.card}|${form.note}|${data.ref}`;
      if (wait > 0 && now === shown) return;
      wait = REDRAW;
      shown = now;
      drawScreen(canvas, state, data, seconds, progress, fonts, form);
      tex.needsUpdate = true;
    },
  };
}
