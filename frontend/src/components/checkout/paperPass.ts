// The printed boarding pass: a sheet of paper simulated as a grid of points held
// at their distances (position-based dynamics), so it feeds out of the slot, hangs,
// sags round wherever it is held and flutters down when let go. Row 0 is the
// pass's bottom edge, which leaves the printer first.
import { color, exp, faceDirection, float, mix, mx_noise_float, normalLocal, smoothstep, texture, uniform, uv, vec2, vec3 } from "three/tsl";
import * as THREE from "three/webgpu";
import { FRONT_Z, HALF_W, PASS, SLOT } from "./kioskShape";

const NX = 13;
const NY = 25;
const STEP = 1 / 180;
const ITERATIONS = 6;
const GRAVITY = 4.3;
const DAMP = 0.996;
/** How strongly air resists the sheet moving flat-on (per second) */
const AIR = 15;
const FEED_SPEED = 0.19;
/** The rollers still hold what has come this far out of the slot */
const GUIDE = 0.03;
const FLOOR = 0.007;
const GRAB_SPREAD = 0.045;
/** Pulled this far, the last of it slips out of the rollers */
const TUG = 0.035;
/** Fastest a point may move in one step */
const MOST = 0.035;
/** Paper off a roll remembers it: how tightly the sheet wants to curl, in metres */
const CURL_RADIUS = 0.32;

export type PaperPhase = "hidden" | "feeding" | "held" | "free";

type Grab = { at: number; target: [number, number, number]; start: [number, number, number]; list: number[]; weight: number[]; off: number[] };
export type Present = { centre: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3 };

export class PaperSim {
  readonly nx = NX;
  readonly ny = NY;
  readonly count = NX * NY;
  readonly dx = PASS.w / (NX - 1);
  readonly dy = PASS.h / (NY - 1);
  readonly end = PASS.h - 0.004;
  p = new Float32Array(this.count * 3);
  private q = new Float32Array(this.count * 3);
  private n = new Float32Array(this.count * 3);
  private free = new Float32Array(this.count);
  private hand = new Float32Array(this.count);
  private links: { a: Int32Array; b: Int32Array; rest: Float32Array; k: Float32Array };
  /** Points far apart on the sheet that may not come much closer: it bends, but never creases */
  private struts: { a: Int32Array; b: Int32Array; least: Float32Array };
  private spare = 0;
  private time = 0;
  phase: PaperPhase = "hidden";
  feed = 0;
  grab: Grab | null = null;
  present: Present | null = null;

  constructor() {
    const [a, b, rest, k]: number[][] = [[], [], [], []];
    const at = (c: number, r: number) => r * NX + c;
    const link = (c0: number, r0: number, c1: number, r1: number, stiff: number) => {
      if (c1 < 0 || c1 >= NX || r1 >= NY) return;
      a.push(at(c0, r0));
      b.push(at(c1, r1));
      rest.push(Math.hypot((c1 - c0) * this.dx, (r1 - r0) * this.dy));
      k.push(stiff);
    };
    const [sa, sb, least]: number[][] = [[], [], []];
    const strut = (c0: number, r0: number, c1: number, r1: number, share: number) => {
      if (c1 < 0 || c1 >= NX || r1 >= NY) return;
      sa.push(at(c0, r0));
      sb.push(at(c1, r1));
      least.push(Math.hypot((c1 - c0) * this.dx, (r1 - r0) * this.dy) * share);
    };
    for (let r = 0; r < NY; r++)
      for (let c = 0; c < NX; c++) {
        strut(c, r, c + 4, r, 0.97);
        strut(c, r, c + 8, r, 0.94);
        strut(c, r, c, r + 6, 0.95);
        strut(c, r, c, r + 12, 0.9);
        // Corners too, or they fold over on their own
        strut(c, r, c + 3, r + 3, 0.96);
        strut(c, r, c - 3, r + 3, 0.96);
        strut(c, r, c + 6, r + 6, 0.93);
        strut(c, r, c - 6, r + 6, 0.93);
        link(c, r, c + 1, r, 1);
        link(c, r, c, r + 1, 1);
        link(c, r, c + 1, r + 1, 0.7);
        link(c, r, c - 1, r + 1, 0.7);
        // Paper resists bending: springs that skip over points, weak so it still curls
        link(c, r, c + 2, r, 0.7);
        link(c, r, c, r + 2, 0.6);
        link(c, r, c + 4, r, 0.4);
        link(c, r, c, r + 4, 0.28);
      }
    this.links = { a: Int32Array.from(a), b: Int32Array.from(b), rest: Float32Array.from(rest), k: Float32Array.from(k) };
    this.struts = { a: Int32Array.from(sa), b: Int32Array.from(sb), least: Float32Array.from(least) };
    this.reset();
  }

  reset() {
    this.phase = "hidden";
    this.feed = 0;
    this.letGo();
    this.present = null;
    this.placeRails(true);
  }

  start() {
    this.reset();
    this.phase = "feeding";
  }

  /** Everything that is still in the rollers goes where the feed puts it */
  private placeRails(all = false) {
    const free = this.phase === "free";
    for (let r = 0; r < NY; r++) {
      const out = this.feed - r * this.dy;
      const held = !free && out <= GUIDE;
      for (let c = 0; c < NX; c++) {
        const i = r * NX + c;
        this.free[i] = held ? 0 : 1;
        if (!held && !all) continue;
        const j = i * 3;
        this.p[j] = (c / (NX - 1) - 0.5) * PASS.w;
        this.p[j + 1] = SLOT.y;
        this.p[j + 2] = SLOT.z + out;
        this.q[j] = this.p[j];
        this.q[j + 1] = this.p[j + 1];
        this.q[j + 2] = this.p[j + 2] - (this.phase === "feeding" ? FEED_SPEED * STEP : 0);
      }
    }
  }

  private normals() {
    const { p, n } = this;
    for (let r = 0; r < NY; r++)
      for (let c = 0; c < NX; c++) {
        const [l, h] = [r * NX + Math.max(0, c - 1), r * NX + Math.min(NX - 1, c + 1)];
        const [d, u] = [Math.max(0, r - 1) * NX + c, Math.min(NY - 1, r + 1) * NX + c];
        const [ax, ay, az] = [p[h * 3] - p[l * 3], p[h * 3 + 1] - p[l * 3 + 1], p[h * 3 + 2] - p[l * 3 + 2]];
        const [bx, by, bz] = [p[u * 3] - p[d * 3], p[u * 3 + 1] - p[d * 3 + 1], p[u * 3 + 2] - p[d * 3 + 2]];
        const [x, y, z] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
        const len = Math.hypot(x, y, z) || 1;
        const j = (r * NX + c) * 3;
        n[j] = x / len;
        n[j + 1] = y / len;
        n[j + 2] = z / len;
      }
  }

  private collide(i: number) {
    const { p, q } = this;
    const j = i * 3;
    if (p[j + 1] < FLOOR) {
      p[j + 1] = FLOOR;
      // Paper lying on the floor stays where it is put
      q[j] += (p[j] - q[j]) * 0.5;
      q[j + 2] += (p[j + 2] - q[j + 2]) * 0.5;
    }
    const [x, y, z] = [p[j], p[j + 1], p[j + 2]];
    const side = HALF_W + 0.008 - Math.abs(x);
    // Nothing wanders off beyond where the camera can follow it
    // (held up to look at it may come closer, and eases back once it is let go)
    if (z > 1.1 && !this.present) {
      const back = (1.1 - z) * 0.012;
      p[j + 2] += back;
      q[j + 2] += back;
    }
    if (side <= 0 || z < -0.34 || y > 1.64) return;
    let face = FRONT_Z + 0.007;
    if (y > 0.84) face = 0.335 - Math.max(0, y - 0.93) * 0.363;
    // The lip round the slot stands proud of the front
    else if (y > 0.55 && y < 0.67 && Math.abs(x) < SLOT.w / 2 + 0.06) face = 0.427;
    const front = face - z;
    if (front <= 0) return;
    if (front < side + 0.02) p[j + 2] = face;
    else p[j] = Math.sign(x || 1) * (HALF_W + 0.008);
  }

  private sub(h: number) {
    this.time += h;
    if (this.phase === "feeding") {
      // A stepper's gait: quick pulses, not a smooth slide
      const pace = 1 + 0.4 * Math.sin(this.time * 46);
      this.feed = Math.min(this.end, this.feed + FEED_SPEED * pace * h);
      if (this.feed >= this.end) this.phase = "held";
    }
    this.placeRails();
    this.normals();
    const { p, q, n, free, present, grab } = this;
    const fall = present ? 0 : GRAVITY * h * h;
    const breeze = Math.sin(this.time * 0.9) * 0.05 + Math.sin(this.time * 2.3) * 0.03;
    for (let i = 0; i < this.count; i++) {
      if (!free[i]) continue;
      const j = i * 3;
      let [vx, vy, vz] = [(p[j] - q[j]) * DAMP, (p[j + 1] - q[j + 1]) * DAMP, (p[j + 2] - q[j + 2]) * DAMP];
      // Air pushes back on whatever part moves flat-on, which is what makes it flutter
      const flat = (vx - breeze * h * 0.2) * n[j] + vy * n[j + 1] + vz * n[j + 2];
      const drag = Math.min(1, AIR * h) * flat;
      vx -= drag * n[j];
      vy -= drag * n[j + 1];
      vz -= drag * n[j + 2];
      const speed = Math.hypot(vx, vy, vz);
      if (speed > MOST) {
        vx *= MOST / speed;
        vy *= MOST / speed;
        vz *= MOST / speed;
      }
      q[j] = p[j];
      q[j + 1] = p[j + 1];
      q[j + 2] = p[j + 2];
      p[j] += vx;
      p[j + 1] += vy - fall;
      p[j + 2] += vz;
    }

    if (present) {
      const ease = 1 - Math.exp(-h * 8);
      for (let r = 0; r < NY; r++)
        for (let c = 0; c < NX; c++) {
          const j = (r * NX + c) * 3;
          const [a, b] = [(c / (NX - 1) - 0.5) * PASS.w, (r / (NY - 1) - 0.5) * PASS.h];
          const lean = Math.sin(this.time * 0.7 + b * 3) * 0.006;
          const t = present.centre;
          const [u, v] = [present.right, present.up];
          p[j] += (t.x + u.x * a + v.x * b + (u.y * v.z - u.z * v.y) * lean - p[j]) * ease;
          p[j + 1] += (t.y + u.y * a + v.y * b + (u.z * v.x - u.x * v.z) * lean - p[j + 1]) * ease;
          p[j + 2] += (t.z + u.z * a + v.z * b + (u.x * v.y - u.y * v.x) * lean - p[j + 2]) * ease;
        }
    }

    // What the hand holds follows it, firmly at the fingers and less further out
    if (grab) {
      const pull = 1 - Math.exp(-h * 70);
      grab.list.forEach((i, k) => {
        const j = i * 3;
        const w = grab.weight[k] * pull;
        for (let a = 0; a < 3; a++) p[j + a] += (grab.target[a] + grab.off[k * 3 + a] - p[j + a]) * w;
      });
      if (this.phase === "held") {
        const [dx, dy, dz] = [grab.target[0] - grab.start[0], grab.target[1] - grab.start[1], grab.target[2] - grab.start[2]];
        if (Math.hypot(dx, dy, dz) > TUG) this.release();
      }
    }

    const { a, b, rest, k } = this.links;
    const hand = this.hand;
    const loose = (i: number) => free[i] * (1 - hand[i] * 0.92);
    for (let it = 0; it < ITERATIONS; it++) {
      if (!present && it % 2 === 0) this.curl();
      for (let s = 0; s < a.length; s++) {
        const [i, j] = [a[s] * 3, b[s] * 3];
        const [wi, wj] = [loose(a[s]), loose(b[s])];
        const total = wi + wj;
        if (total === 0) continue;
        const [dx, dy, dz] = [p[j] - p[i], p[j + 1] - p[i + 1], p[j + 2] - p[i + 2]];
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const pull = ((len - rest[s]) / len / total) * k[s];
        p[i] += dx * pull * wi;
        p[i + 1] += dy * pull * wi;
        p[i + 2] += dz * pull * wi;
        p[j] -= dx * pull * wj;
        p[j + 1] -= dy * pull * wj;
        p[j + 2] -= dz * pull * wj;
      }
      const { a: sa, b: sb, least } = this.struts;
      for (let s = 0; s < sa.length; s++) {
        const [i, j] = [sa[s] * 3, sb[s] * 3];
        const [dx, dy, dz] = [p[j] - p[i], p[j + 1] - p[i + 1], p[j + 2] - p[i + 2]];
        const sq = dx * dx + dy * dy + dz * dz;
        if (sq >= least[s] * least[s]) continue;
        const [wi, wj] = [loose(sa[s]), loose(sb[s])];
        const total = wi + wj;
        if (total === 0) continue;
        const len = Math.sqrt(sq) || 1e-6;
        const push = ((len - least[s]) / len / total) * 0.7;
        p[i] += dx * push * wi;
        p[i + 1] += dy * push * wi;
        p[i + 2] += dz * push * wi;
        p[j] -= dx * push * wj;
        p[j + 1] -= dy * push * wj;
        p[j + 2] -= dz * push * wj;
      }
      if (it % 2 === 1) for (let i = 0; i < this.count; i++) if (free[i]) this.collide(i);
    }
  }

  /** Each point eases towards the bend the roll left in the paper, its edge lifting away from the print */
  private curl() {
    const { p, n, free } = this;
    const sag = (this.dy * this.dy) / (2 * CURL_RADIUS);
    for (let r = 1; r < NY - 1; r++)
      for (let c = 0; c < NX; c++) {
        const i = r * NX + c;
        if (!free[i]) continue;
        const [j, a, b] = [i * 3, (i - NX) * 3, (i + NX) * 3];
        const [fa, fb] = [free[i - NX] * 0.5, free[i + NX] * 0.5];
        for (let k = 0; k < 3; k++) {
          const d = ((p[a + k] + p[b + k]) / 2 - n[j + k] * sag - p[j + k]) * 0.22;
          p[j + k] += d;
          p[a + k] -= d * fa;
          p[b + k] -= d * fb;
        }
      }
  }

  step(dt: number) {
    if (this.phase === "hidden") return;
    this.spare = Math.min(this.spare + dt, STEP * 5);
    while (this.spare >= STEP) {
      this.sub(STEP);
      this.spare -= STEP;
    }
  }

  /** Straight to the end of printing, for visitors who ask for less motion */
  finishFeeding() {
    for (let i = 0; i < 900 && this.phase === "feeding"; i++) this.sub(STEP);
    for (let i = 0; i < 240; i++) this.sub(STEP);
  }

  release() {
    this.phase = "free";
  }

  point(i: number, out: THREE.Vector3) {
    return out.fromArray(this.p, i * 3);
  }

  uvOf(i: number): [number, number] {
    return [(i % NX) / (NX - 1), Math.floor(i / NX) / (NY - 1)];
  }

  hold(at: number, target: THREE.Vector3) {
    const [c0, r0] = [at % NX, Math.floor(at / NX)];
    const [list, weight, off]: number[][] = [[], [], []];
    const j0 = at * 3;
    for (let r = 0; r < NY; r++)
      for (let c = 0; c < NX; c++) {
        const d = Math.hypot((c - c0) * this.dx, (r - r0) * this.dy);
        const w = Math.exp(-(d * d) / (2 * GRAB_SPREAD * GRAB_SPREAD));
        if (w < 0.05) continue;
        const i = r * NX + c;
        list.push(i);
        weight.push(w);
        for (let a = 0; a < 3; a++) off.push(this.p[i * 3 + a] - this.p[j0 + a]);
      }
    this.present = null;
    this.hand.fill(0);
    list.forEach((i, k) => (this.hand[i] = weight[k]));
    this.grab = { at, target: [target.x, target.y, target.z], start: [target.x, target.y, target.z], list, weight, off };
  }

  moveHold(target: THREE.Vector3) {
    if (!this.grab) return;
    this.grab.target[0] = target.x;
    this.grab.target[1] = Math.max(0.03, target.y);
    // Out in front of the machine, not through it
    this.grab.target[2] = Math.abs(target.x) < HALF_W + 0.1 && target.y < 1.7 ? Math.max(FRONT_Z + 0.05, target.z) : target.z;
  }

  letGo() {
    this.grab = null;
    this.hand.fill(0);
  }

  normalAt(i: number, out: THREE.Vector3) {
    return out.fromArray(this.n, i * 3);
  }
}

/* ---------------------------------------------------------------- the sheet */

// Each cell of the grid is drawn as four, on curves through the points, so its
// bends stay round however close it is held to the camera
const FINE = 2;
const LIGHT = new THREE.Vector3(-0.42, 0.72, 0.56).normalize();
/** How wide the rise under the fingers is, in metres */
const PUCKER = 0.024;

export function makePaper(sim: PaperSim, art: HTMLCanvasElement) {
  const [w, h] = [(NX - 1) * FINE + 1, (NY - 1) * FINE + 1];
  const count = w * h;
  const position = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const normal = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const uvs = new Float32Array(count * 2);
  const index: number[] = [];
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      uvs[(r * w + c) * 2] = c / (w - 1);
      uvs[(r * w + c) * 2 + 1] = r / (h - 1);
      if (r < h - 1 && c < w - 1) {
        const a = r * w + c;
        index.push(a, a + 1, a + w + 1, a, a + w + 1, a + w);
      }
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", position);
  geometry.setAttribute("normal", normal);
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(index);

  const tex = new THREE.CanvasTexture(art);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  const grabbed = uniform(0);
  const grabAt = uniform(new THREE.Vector2(0.5, 0.5));
  const heldFacing = uniform(new THREE.Vector3(0, 0, 1));

  const sheet = texture(tex, uv());
  const facing = normalLocal.mul(faceDirection);
  const lit = smoothstep(0.08, 0.14, facing.dot(vec3(LIGHT.x, LIGHT.y, LIGHT.z)));
  const printed = mix(sheet.rgb.mul(vec3(0.76, 0.74, 0.88)), sheet.rgb, lit);
  // The back: plain paper with the print just showing through, and an inked edge
  // so it still stands out against the cream machine
  const rim = float(1).sub(smoothstep(0.62, 0.97, texture(tex, uv()).level(float(2)).a));
  const through = mix(vec3(1, 1, 1), sheet.rgb, 0.14);
  const bare = mix(mix(color("#BDB5D3"), color("#F1E5D6"), lit).mul(through), color("#2B3150"), rim);
  let tone = mix(bare, printed, faceDirection.mul(0.5).add(0.5));

  // While it is held nothing is drawn on it. Every part turned further from the
  // light than the held spot takes one flat lavender tone, so the sheet's real bend
  // shows as cel shading. Paper this stiff doesn't pucker by itself, so the slope
  // of a small rise under the fingers is added to what the light sees
  const light = vec3(LIGHT.x, LIGHT.y, LIGHT.z);
  const from = uv().sub(grabAt).mul(vec2(PASS.w, PASS.h));
  const rise = exp(from.dot(from).div(-2 * PUCKER * PUCKER));
  const slope = from.dot(vec2(LIGHT.x, LIGHT.y)).mul(-0.55 / PUCKER).mul(rise);
  const wobble = mx_noise_float(from.mul(34)).mul(0.035).mul(rise);
  const turned = heldFacing.mul(faceDirection).dot(light).sub(facing.dot(light)).add(slope).add(wobble);
  const bend = smoothstep(0.085, 0.1, turned).mul(grabbed);
  tone = tone.mul(mix(vec3(1, 1, 1), vec3(0.77, 0.74, 0.9), bend));

  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  material.colorNode = tone;
  material.opacityNode = sheet.a;
  material.alphaTest = 0.5;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;

  const group = new THREE.Group();
  group.add(mesh);
  group.visible = false;

  const write = position.array as Float32Array;
  const norm = normal.array as Float32Array;
  const between = (a: number, b: number, c: number, d: number) => (9 * (b + c) - a - d) / 16;

  return {
    group,
    texture: tex,
    grabAt: grabAt.value as THREE.Vector2,
    setGrab(held: number) {
      grabbed.value = held;
      if (sim.grab) sim.normalAt(sim.grab.at, heldFacing.value as THREE.Vector3);
    },
    update() {
      group.visible = sim.phase !== "hidden";
      if (!group.visible) return;
      const p = sim.p;
      for (let r = 0; r < NY; r++)
        for (let c = 0; c < NX; c++)
          for (let a = 0; a < 3; a++) write[(r * FINE * w + c * FINE) * 3 + a] = p[(r * NX + c) * 3 + a];
      // Along the rows, then down the columns
      for (let r = 0; r < h; r += FINE)
        for (let c = 1; c < w; c += FINE)
          for (let a = 0; a < 3; a++) {
            const at = (k: number) => write[(r * w + Math.min(w - 1, Math.max(0, k))) * 3 + a];
            write[(r * w + c) * 3 + a] = between(at(c - 3), at(c - 1), at(c + 1), at(c + 3));
          }
      for (let r = 1; r < h; r += FINE)
        for (let c = 0; c < w; c++)
          for (let a = 0; a < 3; a++) {
            const at = (k: number) => write[(Math.min(h - 1, Math.max(0, k)) * w + c) * 3 + a];
            write[(r * w + c) * 3 + a] = between(at(r - 3), at(r - 1), at(r + 1), at(r + 3));
          }
      for (let r = 0; r < h; r++)
        for (let c = 0; c < w; c++) {
          const [l, g] = [(r * w + Math.max(0, c - 1)) * 3, (r * w + Math.min(w - 1, c + 1)) * 3];
          const [d, u] = [(Math.max(0, r - 1) * w + c) * 3, (Math.min(h - 1, r + 1) * w + c) * 3];
          const [ax, ay, az] = [write[g] - write[l], write[g + 1] - write[l + 1], write[g + 2] - write[l + 2]];
          const [bx, by, bz] = [write[u] - write[d], write[u + 1] - write[d + 1], write[u + 2] - write[d + 2]];
          const [x, y, z] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
          const len = Math.hypot(x, y, z) || 1;
          const j = (r * w + c) * 3;
          norm[j] = x / len;
          norm[j + 1] = y / len;
          norm[j + 2] = z / len;
        }
      position.needsUpdate = true;
      normal.needsUpdate = true;
    },
  };
}
