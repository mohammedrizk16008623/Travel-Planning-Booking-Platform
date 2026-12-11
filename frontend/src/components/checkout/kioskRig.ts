// Everything in the checkout's 3D scene: the kiosk in the site's toon paint, its
// screen, the paper, the camera, and the hand on the paper. React only
// starts it; from then on it runs from the canvas's frame loop.
import type { RootState } from "@react-three/fiber";
import { abs, clamp, color, float, fract, fwidth, length, max, min, mix, mx_noise_float, normalLocal, positionLocal, positionWorld, smoothstep, sqrt, step, texture, uniform, vec2, vec3 } from "three/tsl";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import * as THREE from "three/webgpu";
import { makeCrt } from "./crtScreen";
import { FRONT_Z, HALF_W, PASS, READER, SCREEN, SIGN } from "./kioskShape";
import { makePaper, PaperSim } from "./paperPass";
import { drawLogo, drawPass, drawReader, drawSign, PASS_PX, pageFonts, SCREEN_FIELDS, SCREEN_PX, type Fonts, type PassData, type ScreenForm, type ScreenState } from "./passArt";

/** What the page and the scene say to each other */
export type KioskLink = {
  stage: ScreenState;
  /** The form has a name in it */
  ready: boolean;
  data: PassData | null;
  closer: boolean;
  /** What the kiosk's screen shows of the form */
  form: ScreenForm;
  /** The real field and button, which the scene keeps over their pictures on the screen */
  nameEl: HTMLElement | null;
  payEl: HTMLElement | null;
  /** A real payment: the screen stays on "paying" while this is true, until the bank answers */
  waiting?: boolean;
  /** Kept over the card reader, for a card that slides into it */
  readerEl?: HTMLElement | null;
  /** How far the page has been scrolled through the section: 0 at the screen, 1 down at the slot */
  scrolled: () => number;
  /** Stand the machine in a room (the flight booking's departure hall: a
   * floor, a glass wall just behind it and the airport outside) instead of
   * following the page between its screen and its slot. The view starts up
   * close to the glass looking into the sky, and comes out of it round to
   * the machine, seen a little from its side (`near`); it closes in on its
   * screen while a card form is open on it (`look`), and comes down to the
   * slot by itself once the pass prints. The machine has no sign on top
   * here: its name is printed on its front, and its screen is bigger */
  whole?: boolean;
  /** Where the machine stands in the window, as shares of its size: its
   * base's height and its own height, its middle across; the eye height it
   * is seen from (metres), and how far round to its right (degrees).
   * Optional: at most `span` of the window's width for the machine (on a
   * narrower window it stands smaller, its top where it was), and the share
   * of the width at the left it keeps `clear` of (for words over the glass) */
  stand?: { base: number; tall: number; x: number; eye: number; turn: number; span?: number; clear?: number };
  /** In the room: pixels at the top of the window that sit under the
   * site's navbar. The scene draws there too, but frames the room on what
   * is below them, as if the window started under the navbar */
  top?: number;
  /** 0 in the sky, 1 come out of it to the machine (eased by the scene) */
  near?: number;
  /** In the room: a plane lands on the runway outside as the view comes out
   * of the sky (the page draws it in the scene's `plane`) */
  plane?: boolean;
  /** In the room: close in on the screen (eased by the scene) */
  look?: boolean;
  /** In the room: the real card form, kept over its frame on the screen
   * (ScreenForm.card) once the camera is close in on it */
  cardEl?: HTMLElement | null;
  /** In the room: the sky's part of the window, which the scene keeps over
   * the sky seen through the glass (left of the machine, down to the
   * horizon), with how far the view has come out of it in `data-pulled` */
  paneEl?: HTMLElement | null;
  onStage: (stage: ScreenState) => void;
  onCloser: (closer: boolean) => void;
  /** The view has come down to the slot, or gone back up to the screen */
  onLow: (low: boolean) => void;
  onLive: () => void;
  pay: () => void;
  again: () => void;
  picture: () => string | null;
};

const INK = "#2B3150";
const INK_SIZE = 0.0042;
const SHADE = "#8E87C0";
const TONES: Record<string, { base: string; shade: number }> = {
  body: { base: "#F3E6D3", shade: 0.42 },
  trim: { base: "#E8DACB", shade: 0.42 },
  recess: { base: "#2F3558", shade: 0.1 },
  plinth: { base: "#4A5084", shade: 0.3 },
  sign: { base: "#E2287E", shade: 0.3 },
  button: { base: "#F8EEE1", shade: 0.42 },
  pad: { base: "#3A4170", shade: 0.14 },
  steel: { base: "#C9C4DA", shade: 0.3 },
};
const LIGHT = new THREE.Vector3(-0.42, 0.72, 0.56).normalize();

const PAYING_S = 1.7;
const PAID_S = 0.95;
const FOV = 28;
/** How far the paper comes up to meet the fingers when it is taken hold of */
const LIFT = 0.032;
const WIDE = 1.25;
const NAV = 72;
// How fast the view follows the page's scroll (per second)
const FOLLOW = 9;
const PER = 2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
const degrees = THREE.MathUtils.degToRad;
// The two places the camera goes between as the page scrolls. First the machine
// head on and close, its screen filling the window, where the form is filled in
const AT_SCREEN = {
  at: new THREE.Vector3(0, SCREEN.y, SCREEN.z),
  from: new THREE.Vector3(0, Math.sin(degrees(8)), Math.cos(degrees(8))),
  /** How much of the world the window's height takes in */
  tall: (aspect: number) => Math.max(SCREEN.h / 0.64, SCREEN.w / (0.88 * aspect)),
};
// Or standing in a room (KioskLink.whole): a wider lens, so the hall has
// depth, and far enough to see the airport outside. The view starts up close
// to one pane of the glass, looking up into the sky through it, and comes
// out of it in one move (`reveal` seconds) round to where `stand` puts it
const HALL = { fov: 44, far: 2400, reveal: 3.4 };
const HALL_PER = 2 * Math.tan(degrees(HALL.fov / 2));
// How fast the view closes in on the screen (per second)
const LOOK = 2.4;
const BODY_TALL = 1.475;
/** The machine's screen in the room, bigger in its bezel (the bezel's frame
 * and its recess are widened round it to fit) */
const BIG = { crt: [1.16, 1.1], recess: [1.115, 1.05], trim: [1.04, 1] } as const;
/** The hall, in metres: the glass wall's foot (z) behind the machine, its
 * low sill, the mullions' spacing (one just outside each side of the
 * machine), the transoms across the glass, and its top */
const ROOM = { wall: -0.8, sill: 0.22, bay: 1.9, transoms: [2.25, 4.5], top: 6.4, mullion: 0.035, left: -170, right: 24 };
/** The sun, low over the airport behind the glass: for each metre its light
 * comes into the hall, how far it drops and how far it drifts along the
 * glass (to the right), so the panes fall on the floor as slanted patches */
const SUN = { rise: 0.9, drift: 1.05 };
/** Outside, in metres from the glass: a taxiway close by, the runway in
 * front of the far terminal, and the terminal and its tower (along the
 * glass, to the left) */
const OUT = { taxiway: [26, 44], runway: [88, 112], terminal: 260, tower: -235 };
/** A plane landing on the runway, the real airliner (KioskLink.plane), in
 * seconds from when the view starts out of the sky: it comes down the glide
 * from `high` metres, touches down at `touch` and rolls `roll` metres to a
 * stop at `stop`, its middle `at` across the window as seen from where the
 * view comes to rest. Nose up `pitch` on the glide, `flarePitch` more in the
 * flare (the last `flare` metres), lowered over `derotate` of the roll. Its
 * outline is `ink` metres thick, for its size far off */
const LAND = { touch: 5.2, stop: 8, roll: 95, high: 48, flare: 70, pitch: 0.03, flarePitch: 0.06, derotate: 0.3, at: 0.34, ink: 0.32 };
// The airliner's main wheels (model metres, as home/FoldScene.tsx)
const MAIN_WHEELS = [1.4, -4.58] as const;
const NOSE_RIGHT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const START = { at: new THREE.Vector3(-ROOM.bay, 1.45, ROOM.wall + 0.5), pitch: degrees(24) };
const Y_AXIS = new THREE.Vector3(0, 1, 0);

type Stand = NonNullable<KioskLink["stand"]>;
const STAND: Stand = { base: 0.93, tall: 0.8, x: 0.72, eye: 0.9, turn: 15 };
// How wide the machine looks for its height as the room stands it (a share
// of the window's height, measured on screen), for Stand.span
const MACHINE_WIDE = 0.46;
const fitted: Stand = { ...STAND };
/** The stand, made smaller and moved across so the machine fits Stand.span
 * and Stand.clear (unchanged without them) */
function fitStand(st: Stand, aspect: number): Stand {
  if (st.span === undefined && st.clear === undefined) return st;
  const span = st.span ?? 1;
  const across = (MACHINE_WIDE * st.tall) / aspect;
  const tall = across > span ? (st.tall * span) / across : st.tall;
  const half = Math.min(across, span) / 2;
  fitted.tall = tall;
  fitted.base = st.base - st.tall + tall;
  fitted.x = Math.min(Math.max(st.x, (st.clear ?? 0) + half), 0.98 - half);
  fitted.eye = st.eye;
  fitted.turn = st.turn;
  return fitted;
}
type Pose = { pos: THREE.Vector3; yaw: number; pitch: number; vp: THREE.Vector2 };
const makePose = (): Pose => ({ pos: new THREE.Vector3(), yaw: 0, pitch: 0, vp: new THREE.Vector2(0.5, 0.5) });
function blend(a: Pose, b: Pose, k: number) {
  a.pos.lerp(b.pos, k);
  a.yaw += (b.yaw - a.yaw) * k;
  a.pitch += (b.pitch - a.pitch) * k;
  a.vp.lerp(b.vp, k);
}
/** Where the camera stands to see the machine where `stand` has it: level,
 * at eye height, the horizon there; its distance from the machine's height
 * in the window, turned `turn` round to its right, and the view swung left
 * by as much as puts the machine `x` across */
function restPose(stand: Stand, aspect: number, out: Pose) {
  const st = fitStand(stand, aspect);
  out.vp.set(0.5, st.base - (st.eye * st.tall) / BODY_TALL);
  const depth = BODY_TALL / (st.tall * HALL_PER);
  const lat = (st.x - 0.5) * aspect * HALL_PER * depth;
  out.yaw = degrees(st.turn) + Math.atan(lat / depth);
  out.pitch = 0;
  out.pos.set(-lat, 0, depth).applyAxisAngle(Y_AXIS, out.yaw);
  out.pos.set(out.pos.x, st.eye, FRONT_Z + out.pos.z);
  return out;
}
// Then lower and further off: the slot and the pass hanging from it
const AT_SLOT = {
  at: new THREE.Vector3(0, 0.53, 0.2),
  from: new THREE.Vector3(0.1, 0.14, 1).normalize(),
  tall: (aspect: number) => Math.max(1.2, 0.86 / aspect),
};

function paintKiosk(scene: THREE.Object3D) {
  const group = new THREE.Group();
  const lit = smoothstep(0.1, 0.16, normalLocal.dot(vec3(LIGHT.x, LIGHT.y, LIGHT.z)));
  const p = positionLocal;
  const paint = float(1).add(mx_noise_float(p.mul(5)).mul(0.028)).add(mx_noise_float(p.mul(vec3(26, 3, 26))).mul(0.016));
  const tone = (base: string, shade: number) => {
    const c = new THREE.Color(base);
    return mix(uniform(c.clone().lerp(new THREE.Color(SHADE), shade)), uniform(c), lit).mul(paint);
  };

  // The two magenta trails that sweep up the body, round its corner and along its side
  const along = p.x.add(float(0.4).sub(p.z));
  const t = clamp(along.sub(0.03).div(0.92), 0, 1);
  const rise = t.mul(t).mul(float(3).sub(t.mul(2)));
  const mid = rise.mul(0.6).add(0.11);
  const steep = sqrt(t.mul(float(1).sub(t)).mul(6 * (0.6 / 0.92)).pow(2).add(1));
  const taper = smoothstep(0.02, 0.3, along);
  const stripe = (centre: typeof mid, half: typeof mid) => {
    const d = abs(p.y.sub(centre)).div(steep);
    const aa = fwidth(d).max(0.0005);
    // Where it thins to nothing it stops, instead of running on as a hairline
    return float(1).sub(smoothstep(half.sub(aa), half.add(aa), d)).mul(smoothstep(0.002, 0.006, half));
  };
  const trails = stripe(mid, taper.mul(0.036)).add(stripe(mid.add(0.09), taper.mul(0.02))).min(1).mul(smoothstep(-0.31, -0.3, p.x)).mul(float(1).sub(smoothstep(0.79, 0.8, p.y)));

  const mats = new Map<string, THREE.Material>();
  const glow = uniform(0.6);
  const material = (name: string) => {
    let m = mats.get(name);
    if (m) return m;
    const n = new THREE.MeshBasicNodeMaterial();
    if (name === "glow") n.colorNode = mix(color("#E79A4C"), color("#FFE9B8"), glow);
    else {
      const { base, shade } = TONES[name] ?? TONES.body;
      n.colorNode = name === "body" ? mix(tone(base, shade), tone("#E2287E", 0.3), trails) : tone(base, shade);
    }
    mats.set(name, n);
    return (m = n);
  };

  const ink = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  ink.colorNode = color(INK);
  ink.positionNode = positionLocal.add(normalLocal.mul(INK_SIZE));

  // Each painted part, and its ink, by the model's part (node) and paint
  const parts: { node: string; paint: string; meshes: THREE.Mesh[] }[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const part = o as THREE.Mesh;
    if (!part.isMesh) return;
    let top: THREE.Object3D = part;
    while (top.parent && top.parent !== scene) top = top.parent;
    const name = (part.material as THREE.Material).name;
    const geometry = part.geometry.clone().applyMatrix4(part.matrixWorld);
    const meshes = [new THREE.Mesh(geometry, material(name))];
    parts.push({ node: top.name, paint: name, meshes });
    group.add(meshes[0]);
    if (name === "glow" || name === "steel") return;
    if (part.parent?.name === "hardware" || o.name === "hardware") return;
    const bare = new THREE.BufferGeometry();
    bare.setAttribute("position", geometry.attributes.position);
    bare.setIndex(geometry.index);
    const welded = mergeVertices(bare, 1e-4);
    welded.computeVertexNormals();
    meshes.push(new THREE.Mesh(welded, ink));
    group.add(meshes[1]);
  });
  return { group, glow, parts };
}

function decal(w: number, h: number) {
  const canvas = document.createElement("canvas");
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true });
  const t = texture(tex);
  m.colorNode = t.rgb;
  m.opacityNode = t.a;
  return { canvas, tex, mesh: new THREE.Mesh(new THREE.PlaneGeometry(w, h), m) };
}

/** The scale, in the screen's own plane and about its middle, that makes
 * the screen and its bezel bigger (BIG) */
function inScreen(sx: number, sy: number) {
  const at = new THREE.Vector3(0, SCREEN.y, SCREEN.z);
  const turn = new THREE.Matrix4().makeRotationX(-SCREEN.tilt);
  return new THREE.Matrix4()
    .makeTranslation(at.x, at.y, at.z)
    .multiply(turn)
    .multiply(new THREE.Matrix4().makeScale(sx, sy, 1))
    .multiply(turn.clone().invert())
    .multiply(new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z));
}

/** The departure hall round the machine (KioskLink.whole): a tiled cream
 * floor with the sun through the glass on it, the glass wall behind, thin
 * navy mullions on a low sill, and outside, flat and far, the airport: its
 * apron and runway and the terminal's silhouette. The glass is clear, so the
 * page's sky behind the canvas shows through it; `outside` fades the airport
 * in as the view comes out of the sky */
function makeRoom() {
  const room = new THREE.Group();
  const flat = (hex: string) => {
    const m = new THREE.MeshBasicNodeMaterial();
    m.colorNode = color(hex);
    return m;
  };
  const navy = flat("#232A4D");
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, to: THREE.Group = room) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    to.add(b);
  };
  const p = positionWorld;
  const soft = (d: typeof p.x, edge: number) => {
    const aa = fwidth(d).max(0.0004);
    return float(1).sub(smoothstep(float(edge).sub(aa), float(edge).add(aa), d));
  };
  const across = ROOM.right - ROOM.left;
  const middle = (ROOM.left + ROOM.right) / 2;

  // The floor: cream tiles with fine ink joints, in the sun through the
  // panes, the mullions', transoms' and machine's shadows slanting across it
  const tile = 0.6;
  const joint = (v: typeof p.x) => abs(fract(v.div(tile)).sub(0.5)).mul(tile);
  const lines = soft(min(joint(p.x.add(tile / 2)), joint(p.z.sub(FRONT_Z))), 0.006).mul(0.12);
  const into = p.z.sub(ROOM.wall);
  // Where on the glass the light at this spot came through
  const high = into.mul(SUN.rise);
  const along = p.x.sub(into.mul(SUN.drift));
  const blur = into.mul(0.012).add(0.012);
  const bar = (d: typeof p.x, half: number) => float(1).sub(smoothstep(blur.mul(-1).add(half), blur.add(half), d));
  let sun = float(1).mul(smoothstep(float(ROOM.sill).sub(blur), float(ROOM.sill).add(blur), high).mul(float(1).sub(smoothstep(float(ROOM.top).sub(blur), float(ROOM.top), high))));
  sun = sun.mul(float(1).sub(bar(abs(fract(along.div(ROOM.bay)).sub(0.5)).mul(ROOM.bay), 0.04)));
  for (const t of ROOM.transoms) sun = sun.mul(float(1).sub(bar(abs(high.sub(t)), 0.03)));
  // The machine's own shadow: back along the light, does it meet the machine?
  let blocked = float(0).mul(1);
  for (const h of [0.1, 0.35, 0.6, 0.85, 1.1, 1.35]) {
    const q = abs(vec2(p.x.sub((SUN.drift * h) / SUN.rise), p.z.sub(h / SUN.rise).sub(0.02))).sub(vec2(HALF_W - 0.02, 0.36));
    const out = length(max(q, vec2(0, 0))).add(min(max(q.x, q.y), float(0)));
    blocked = max(blocked, float(1).sub(smoothstep(-0.01, blur.mul(2), out)));
  }
  sun = sun.mul(float(1).sub(blocked));
  // Close round its foot, a soft dark contact shadow, and a faint
  // reflection of its navy plinth just in front
  const q = abs(vec2(p.x, p.z.sub(0.02))).sub(vec2(HALF_W - 0.04, 0.34));
  const foot = length(max(q, vec2(0, 0))).add(min(max(q.x, q.y), float(0)));
  const contact = float(1).sub(smoothstep(-0.03, 0.18, foot)).mul(0.36).add(float(1).sub(smoothstep(-0.01, 0.025, foot)).mul(0.3));
  const mirror = float(1)
    .sub(smoothstep(HALF_W - 0.08, HALF_W, abs(p.x)))
    .mul(smoothstep(FRONT_Z - 0.02, FRONT_Z + 0.02, p.z))
    .mul(float(1).sub(smoothstep(FRONT_Z, FRONT_Z + 0.3, p.z)))
    .mul(0.14);
  const floor = new THREE.MeshBasicNodeMaterial();
  const lit = mix(color("#DED0D8"), color("#FCF1DF"), sun);
  floor.colorNode = mix(mix(mix(lit, color("#232A4D"), lines), color("#8E87C0"), contact), color("#4A5084"), mirror);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(across, 16), floor);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(middle, 0, ROOM.wall + 8);
  room.add(ground);

  // The wall: a low sill along the glass's foot, navy capped, the mullions,
  // transoms across, and a beam at the top
  const sillDepth = 0.12;
  const back = ROOM.wall - sillDepth / 2;
  box(across, ROOM.sill, sillDepth, middle, ROOM.sill / 2, back, flat("#CDC7DF"));
  box(across, 0.035, sillDepth + 0.02, middle, ROOM.sill, back + 0.01, navy);
  box(across, 0.03, sillDepth + 0.01, middle, 0.015, back + 0.005, navy);
  const tall = ROOM.top - ROOM.sill;
  // (Half a bay off the machine's middle, so none straight behind it)
  for (let x = ROOM.bay / 2; x < ROOM.right; x += ROOM.bay) box(ROOM.mullion, tall, 0.07, x, ROOM.sill + tall / 2, ROOM.wall - 0.05, navy);
  for (let x = -ROOM.bay / 2; x > ROOM.left; x -= ROOM.bay) box(ROOM.mullion, tall, 0.07, x, ROOM.sill + tall / 2, ROOM.wall - 0.05, navy);
  for (const t of ROOM.transoms) box(across, 0.03, 0.05, middle, t, ROOM.wall - 0.05, navy);
  box(across, 0.3, 0.3, middle, ROOM.top, ROOM.wall - 0.05, navy);

  // A few long, soft glints slanting across the glass
  const glints = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  glints.colorNode = color("#FFF6EA");
  const slant = fract(p.x.add(p.y.mul(0.75)).div(5.3));
  glints.opacityNode = smoothstep(0.08, 0.14, slant)
    .mul(float(1).sub(smoothstep(0.22, 0.3, slant)))
    .mul(0.1)
    .add(smoothstep(0.38, 0.4, slant).mul(float(1).sub(smoothstep(0.42, 0.45, slant))).mul(0.08));
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(across, tall), glints);
  pane.position.set(middle, ROOM.sill + tall / 2, ROOM.wall - 0.02);
  pane.renderOrder = 2;
  room.add(pane);

  // Outside: the apron, paler and hazier with distance, the runway across
  // it, and the far terminal and its tower, all flat
  const outside = new THREE.Group();
  const shown = uniform(1);
  const out = into.mul(-1);
  const haze = smoothstep(30, 900, out).mul(0.85);
  const far = (hex: string, least = 0) => {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true });
    m.colorNode = mix(color(hex), color("#DCD7EC"), haze.max(least));
    m.opacityNode = shown;
    return m;
  };
  const apron = far("#F2CDAF");
  const band = ([r0, r1]: readonly number[]) => smoothstep(r0 - 0.3, r0, out).mul(float(1).sub(smoothstep(r1, r1 + 0.3, out)));
  const dash = ([r0, r1]: readonly number[], wide: number) => soft(abs(out.sub((r0 + r1) / 2)), wide).mul(step(0.55, fract(p.x.div(36))));
  const runway = band(OUT.taxiway).max(band(OUT.runway));
  const dashes = dash(OUT.taxiway, 0.5).max(dash(OUT.runway, 1.2)).mul(runway);
  const tarmac = mix(mix(color("#F2CDAF"), color("#DCD7EC"), haze), mix(color("#BFB7D4"), color("#DCD7EC"), haze), runway);
  apron.colorNode = mix(tarmac, color("#F7F1F6"), dashes);
  const field = new THREE.Mesh(new THREE.PlaneGeometry(2600, 1400), apron);
  field.rotation.x = -Math.PI / 2;
  field.position.set(-400, -0.01, ROOM.wall - 0.06 - 700);
  outside.add(field);
  const z = ROOM.wall - OUT.terminal;
  const hall = far("#C2BBDD", 0.3);
  const roof = far("#9C94C4", 0.3);
  const glass = far("#A9A1CC", 0.3);
  const tx = OUT.tower;
  box(240, 9, 30, tx - 40, 4.5, z, hall, outside);
  box(240.4, 2.6, 30.4, tx - 40, 5.6, z, glass, outside);
  box(242, 1.2, 31, tx - 40, 9.4, z, roof, outside);
  box(90, 14, 30, tx - 100, 7, z - 30, hall, outside);
  box(91, 1.2, 31, tx - 100, 14.4, z - 30, roof, outside);
  box(150, 6, 24, tx - 320, 3, z - 40, hall, outside);
  box(4, 40, 4, tx, 20, z + 20, hall, outside);
  box(11, 6, 11, tx, 42, z + 20, roof, outside);
  box(13, 1.4, 13, tx, 45.6, z + 20, hall, outside);
  room.add(outside);

  // The landing plane's shadow on the runway, fainter the higher it is
  const shade = uniform(0);
  const dark = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  dark.colorNode = color("#8E87C0");
  dark.opacityNode = float(1).sub(smoothstep(0.45, 1, length(positionLocal.xy.mul(2)))).mul(shade).mul(shown);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), dark);
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(34, 30, 1);
  shadow.visible = false;
  room.add(shadow);
  return { room, shown, shadow, shade };
}

export function makeKioskRig(model: THREE.Object3D) {
  let link: KioskLink | null = null;
  const { group: kiosk, glow, parts } = paintKiosk(model);
  const root = new THREE.Group();
  root.add(kiosk);

  const crt = makeCrt();
  kiosk.add(crt.mesh);

  const sign = decal(SIGN.w, SIGN.h);
  sign.mesh.position.set(0, SIGN.y - Math.sin(SIGN.tip) * SIGN.face, SIGN.z + Math.cos(SIGN.tip) * SIGN.face);
  sign.mesh.rotation.x = SIGN.tip;
  const reader = decal(READER.w, READER.h);
  reader.mesh.position.set(READER.x, READER.y, READER.z);
  reader.mesh.rotation.x = -READER.tilt;
  kiosk.add(sign.mesh, reader.mesh);
  drawReader(reader.canvas);
  // Its name on its front, for when it stands in a room without its sign
  const logo = decal(0.42, 0.1);
  logo.mesh.position.set(0, 0.758, FRONT_Z + 0.003);
  logo.mesh.visible = false;
  kiosk.add(logo.mesh);
  let room: ReturnType<typeof makeRoom> | null = null;
  // The plane landing outside (KioskLink.plane): the airliner is drawn in
  // `plane` (KioskScene), its gear down; seconds into the landing, -1 for none
  const plane = new THREE.Group();
  plane.visible = false;
  const gear = { current: 1 };
  let landing = -1;

  const art = document.createElement("canvas");
  art.width = PASS_PX.w;
  art.height = PASS_PX.h;
  const sim = new PaperSim();
  const paper = makePaper(sim, art);
  root.add(paper.group);

  let fonts: Fonts = { display: "sans-serif", mono: "monospace" };
  const lettering = () => {
    drawSign(sign.canvas, fonts);
    sign.tex.needsUpdate = true;
    drawLogo(logo.canvas, fonts);
    logo.tex.needsUpdate = true;
  };
  fonts = pageFonts();
  lettering();
  void Promise.all([document.fonts.load(`italic 800 40px ${fonts.display}`), document.fonts.load(`700 20px ${fonts.mono}`), document.fonts.load(`500 20px ${fonts.mono}`)]).then(lettering, () => {});

  let clock = 0;
  /** How far the view has come down from the screen to the slot, following the page */
  let down = 0;
  let low = false;
  let held = 0;
  /** How far the view has slid up to keep paper on the floor in sight, in pixels */
  let pan = 0;
  let camera: THREE.PerspectiveCamera | null = null;
  let size = { width: 1, height: 1 };
  /** The window's width over the height the room is framed in (KioskLink.top) */
  const framed = (l: KioskLink | null | undefined) => size.width / Math.max(1, size.height - (l?.whole ? (l.top ?? 0) : 0));
  /** How far the view has come out of the sky to the machine
   * (KioskLink.near, over HALL.reveal seconds), and closed in on its screen
   * (KioskLink.look) */
  let walked = 0;
  let looked = 0;
  const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const go = (to: KioskLink, stage: ScreenState) => {
    to.stage = stage;
    clock = 0;
    to.onStage(stage);
  };
  const closeUp = (to: KioskLink, on: boolean) => {
    to.closer = on;
    to.onCloser(on);
  };

  // The part of the window free for the pass when it is held up to look at
  const frameOf = (W: number, H: number) => (W / H >= WIDE ? { x: W * 0.14, y: NAV, w: W * 0.72, h: H - NAV } : { x: 0, y: NAV - 8, w: W, h: H - NAV - 96 });
  const focus = new THREE.Vector3();
  const from = new THREE.Vector3();
  const vp = new THREE.Vector2();
  const poses = { at: makePose(), to: makePose() };
  const turn = new THREE.Euler(0, 0, 0, "YXZ");

  const placeCamera = () => {
    if (!camera) return;
    const { width: W, height: H } = size;
    const aspect = W / H;
    if (link?.whole) {
      const top = link.top ?? 0;
      const Hf = H - top;
      const aspect = framed(link);
      if (camera.fov !== HALL.fov) {
        camera.fov = HALL.fov;
        camera.far = HALL.far;
        camera.updateProjectionMatrix();
      }
      const st = link.stand ?? STAND;
      const { at, to } = poses;
      // Up close to the glass, looking up into the sky, then out of it
      at.pos.copy(START.at);
      [at.yaw, at.pitch] = [0, START.pitch];
      at.vp.set(0.5, 0.5);
      blend(at, restPose(st, aspect, to), THREE.MathUtils.smootherstep(walked, 0, 1));
      // Closed in on the screen, straight in front of it, a card form on it
      const k = THREE.MathUtils.smootherstep(looked, 0, 1);
      if (k > 0) {
        const tall = Math.max((SCREEN.h * BIG.crt[1] * Math.cos(SCREEN.tilt)) / 0.8, (SCREEN.w * BIG.crt[0]) / (0.88 * aspect));
        to.pos.set(0, SCREEN.y, SCREEN.z + tall / HALL_PER);
        [to.yaw, to.pitch] = [0, 0];
        to.vp.set(0.5, 0.5);
        blend(at, to, k);
      }
      // Printing: down in front of the slot and the pass hanging from it,
      // a little from its side still
      const d = THREE.MathUtils.smootherstep(down, 0, 1);
      if (d > 0) {
        const tall = Math.max(1.15, 0.8 / aspect);
        to.yaw = degrees(st.turn) * 0.6;
        to.pitch = 0;
        to.pos.set(0, 0, tall / HALL_PER).applyAxisAngle(Y_AXIS, to.yaw).add(focus.set(0, 0.52, FRONT_Z));
        to.vp.set(0.5, 0.5);
        blend(at, to, d);
      }
      camera.position.copy(at.pos);
      camera.quaternion.setFromEuler(turn.set(at.pitch, at.yaw, 0));
      vp.copy(at.vp);
      // Framed on the window below the navbar; the view runs on up under it
      camera.aspect = aspect;
      camera.setViewOffset(W, Hf, (0.5 - vp.x) * W, (0.5 - vp.y) * Hf + pan - top, W, H);
      camera.updateMatrixWorld();
      return;
    }
    const e = THREE.MathUtils.smootherstep(down, 0, 1);
    const [near, far] = [AT_SCREEN.tall(aspect) / PER, AT_SLOT.tall(aspect) / PER];
    focus.lerpVectors(AT_SCREEN.at, AT_SLOT.at, e);
    from.lerpVectors(AT_SCREEN.from, AT_SLOT.from, e).normalize();
    camera.position.copy(focus).addScaledVector(from, near * (far / near) ** e);
    camera.lookAt(focus);
    // Clear of the navbar, and lower down of the buttons under a narrow window's view
    const middle = THREE.MathUtils.lerp(H / 2 + NAV * 0.2, aspect >= WIDE ? H / 2 + NAV * 0.2 : H / 2 - 28, e);
    camera.setViewOffset(W, H, 0, H / 2 - middle + pan, W, H);
    camera.updateMatrixWorld();
  };

  // The real field and button go exactly over their pictures on the bowed glass
  const glass = new THREE.Vector3();
  const onGlass = (x: number, y: number) => {
    const [tx, ty] = [x / SCREEN_PX.w - 0.5, 0.5 - y / SCREEN_PX.h];
    let [qx, qy] = [tx, ty];
    // The tube's bow (crtScreen.ts), undone
    for (let i = 0; i < 4; i++) {
      const k = 0.96 * (1 + 0.2 * (qx * qx + qy * qy));
      [qx, qy] = [tx / k, ty / k];
    }
    glass.set(qx * SCREEN.w, qy * SCREEN.h, 0.016 * (1 - 4 * qx * qx) * (1 - 4 * qy * qy)).applyMatrix4(crt.mesh.matrixWorld).project(camera!);
    return [((glass.x + 1) / 2) * size.width, ((1 - glass.y) / 2) * size.height];
  };
  const overPicture = (el: HTMLElement | null | undefined, box: { x: number; y: number; w: number; h: number }, on: boolean, keep = false) => {
    if (!el) return;
    // (A box with a form in it is only hidden, so the form keeps its size)
    if (keep) el.style.visibility = on ? "visible" : "hidden";
    else el.style.display = on ? "block" : "none";
    if (!on && !keep) return;
    // (All four corners: from the side, the box is not square on to the view)
    const corners = [onGlass(box.x, box.y), onGlass(box.x + box.w, box.y), onGlass(box.x, box.y + box.h), onGlass(box.x + box.w, box.y + box.h)];
    const [x0, y0] = [Math.min(...corners.map((c) => c[0])), Math.min(...corners.map((c) => c[1]))];
    const [x1, y1] = [Math.max(...corners.map((c) => c[0])), Math.max(...corners.map((c) => c[1]))];
    el.style.width = `${(x1 - x0).toFixed(1)}px`;
    el.style.height = `${(y1 - y0).toFixed(1)}px`;
    el.style.transform = `translate(${x0.toFixed(1)}px, ${y0.toFixed(1)}px)`;
  };

  // The sky's part of the window: left of the machine, down to the horizon
  const corner = new THREE.Vector3();
  const toWindow = (x: number, y: number, z: number) => {
    corner.set(x, y, z).project(camera!);
    return [((corner.x + 1) / 2) * size.width, ((1 - corner.y) / 2) * size.height] as const;
  };
  const ahead = new THREE.Vector3();
  const rest = makePose();
  const wheels = new THREE.Vector3();
  /** The plane down the glide onto the runway and along it to a stop, as
   * far into the window as LAND.at from where the view comes to rest */
  const placePlane = (l: KioskLink) => {
    if (!room || landing < 0) return;
    restPose(l.stand ?? STAND, framed(l), rest);
    const across = (LAND.at - 0.5) * framed(l) * HALL_PER;
    const [dx, dz] = [across * Math.cos(rest.yaw) - Math.sin(rest.yaw), -across * Math.sin(rest.yaw) - Math.cos(rest.yaw)];
    const line = ROOM.wall - (OUT.runway[0] + OUT.runway[1]) / 2;
    const stop = rest.pos.x + (dx * (line - rest.pos.z)) / dz;
    const speed = (2 * LAND.roll) / (LAND.stop - LAND.touch);
    let along: number;
    let high = 0;
    let pitch: number;
    if (landing < LAND.touch) {
      // Down the glide, rounding out into the flare
      const d = speed * (LAND.touch - landing);
      const all = speed * LAND.touch;
      high = ((LAND.high * (all + LAND.flare)) / (all * all)) * ((d * d) / (d + LAND.flare));
      along = -LAND.roll - d;
      pitch = LAND.pitch + LAND.flarePitch * THREE.MathUtils.smoothstep(1 - d / all, 0.8, 1);
    } else {
      // Braking along the runway to a stop, the nose coming down
      const r = Math.min((landing - LAND.touch) / (LAND.stop - LAND.touch), 1);
      along = -LAND.roll * (1 - r) ** 2;
      pitch = THREE.MathUtils.lerp(LAND.pitch + LAND.flarePitch, 0, THREE.MathUtils.smoothstep(r, 0, LAND.derotate));
    }
    plane.quaternion.setFromAxisAngle(Z_AXIS, pitch).multiply(NOSE_RIGHT);
    wheels.set(MAIN_WHEELS[0], MAIN_WHEELS[1], 0).applyQuaternion(plane.quaternion);
    plane.position.set(stop + along, high, line).sub(wheels);
    plane.visible = true;
    room.shadow.visible = true;
    room.shadow.position.set(stop + along, 0.05, line);
    room.shade.value = 0.32 * (1 - THREE.MathUtils.smoothstep(high, 0, 30));
  };
  const placeRoom = (l: KioskLink) => {
    const { width: W, height: H } = size;
    // The airport comes out of the haze as the view comes out of the sky
    if (room) room.shown.value = THREE.MathUtils.smoothstep(walked, 0.25, 0.7);
    const el = l.paneEl;
    if (!el || !camera) return;
    camera.getWorldDirection(ahead).setY(0).normalize().multiplyScalar(1000).add(camera.position);
    const horizon = THREE.MathUtils.clamp(toWindow(ahead.x, camera.position.y, ahead.z)[1], H * 0.25, H);
    const machine = toWindow(-HALF_W, 1.2, FRONT_Z)[0];
    el.style.width = `${THREE.MathUtils.clamp(machine, W * 0.5, W).toFixed(1)}px`;
    el.style.height = `${horizon.toFixed(1)}px`;
    el.dataset.pulled = THREE.MathUtils.smootherstep(walked, 0, 1).toFixed(4);
  };

  // Held up to the camera, flat, filling most of the free space
  const v = new THREE.Vector3();
  const present = { centre: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() };
  const placePresent = () => {
    if (!camera) return;
    const { width: W, height: H } = size;
    const r = frameOf(W, H);
    const per = 2 * Math.tan(degrees(camera.fov / 2));
    const fill = Math.min((0.86 * r.h) / H, (0.8 * r.w * H) / (W * H) * (W / H) * (PASS.h / PASS.w));
    const depth = PASS.h / (per * fill);
    v.set(((r.x + r.w / 2) / W) * 2 - 1, 1 - ((r.y + r.h / 2) / H) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
    present.right.setFromMatrixColumn(camera.matrixWorld, 0);
    present.up.setFromMatrixColumn(camera.matrixWorld, 1);
    const forward = v.dot(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 2).negate());
    present.centre.copy(camera.position).addScaledVector(v, depth / forward);
    sim.present = present;
  };

  return {
    root,
    plane,
    gear,
    ink: LAND.ink,
    attach(to: KioskLink) {
      link = to;
      to.pay = () => {
        if (to.stage === "idle" && to.ready) go(to, "paying");
      };
      to.again = () => {
        sim.reset();
        closeUp(to, false);
        go(to, "idle");
      };
      to.picture = () => (sim.phase === "hidden" ? null : art.toDataURL("image/png"));
      if (to.whole) {
        // Standing in the room: no sign on top, its name on its front
        // instead, and a bigger, calmer screen
        for (const part of parts) {
          if (part.node === "sign") part.meshes.forEach((m) => (m.visible = false));
          if (part.node === "bezel") {
            const [sx, sy] = part.paint === "recess" ? BIG.recess : BIG.trim;
            const m = inScreen(sx, sy);
            part.meshes.forEach((mesh) => {
              mesh.matrixAutoUpdate = false;
              mesh.matrix.copy(m);
            });
          }
        }
        sign.mesh.visible = false;
        logo.mesh.visible = true;
        crt.mesh.scale.set(BIG.crt[0], BIG.crt[1], 1);
        crt.setSoft(true);
        room ??= makeRoom();
        root.add(room.room);
        // (After a reload it is already in, and the plane has landed)
        walked = to.near ?? 0;
        if (to.plane) {
          landing = walked >= 1 ? LAND.stop : 0;
        }
      }
    },

    frame(state: RootState, delta: number) {
      const l = link;
      if (!l) return;
      camera = state.camera as unknown as THREE.PerspectiveCamera;
      size = state.size;
      const dt = Math.min(delta, 0.05);
      const seconds = state.clock.elapsedTime;
      const still = calm();
      clock += dt;
      let progress = 0;
      if (l.stage === "paying") {
        progress = clock / PAYING_S;
        if (l.waiting) progress = Math.min(progress, 0.35 + 0.6 * (1 - Math.exp(-clock / 6)));
        else if (progress >= 1) go(l, "paid");
      } else if (l.stage === "paid" && clock > PAID_S && l.data) {
        drawPass(art, l.data, fonts);
        paper.texture.needsUpdate = true;
        sim.start();
        if (still) sim.finishFeeding();
        go(l, "printing");
      } else if (l.stage === "printing") {
        progress = sim.feed / sim.end;
        if (sim.phase === "held") go(l, "take");
      } else if (l.stage === "take" && sim.phase === "free") go(l, "done");

      // The page's scroll carries the camera, which eases after it (in a
      // room, the printing does)
      const wanted = l.whole ? (l.stage === "printing" || l.stage === "take" || l.stage === "done" ? 1 : 0) : l.scrolled();
      if (l.whole) {
        const near = l.near ?? 0;
        walked = still ? near : walked + THREE.MathUtils.clamp(near - walked, -dt / HALL.reveal, dt / HALL.reveal);
        if (landing >= 0 && near >= 1) landing = still ? LAND.stop : Math.min(landing + dt, LAND.stop);
        looked = still ? +!!l.look : THREE.MathUtils.damp(looked, +!!l.look, LOOK, dt);
        if (Math.abs(looked - +!!l.look) < 0.0005) looked = +!!l.look;
      }
      down = still ? wanted : THREE.MathUtils.damp(down, wanted, FOLLOW, dt);
      if (Math.abs(down - wanted) < 0.0005) down = wanted;
      if (low !== down > 0.5) {
        low = down > 0.5;
        l.onLow(low);
      }
      placeCamera();
      crt.mesh.updateWorldMatrix(true, false);
      // (In a room, once walked up to it; the card form once close in)
      const atForm = l.stage === "idle" && down < 0.04 && (!l.whole || (walked > 0.98 && (looked < 0.03 || looked > 0.97) && !l.form.card));
      overPicture(l.nameEl, SCREEN_FIELDS.name, atForm);
      overPicture(l.payEl, SCREEN_FIELDS.pay, atForm);
      overPicture(l.cardEl, SCREEN_FIELDS.card, l.stage === "idle" && !!l.form.card && looked > 0.97, true);
      if (l.whole) {
        placeRoom(l);
        placePlane(l);
      }
      if (l.readerEl) {
        reader.mesh.updateWorldMatrix(true, false);
        const corner = (x: number, y: number) => {
          v.set(x * READER.w, y * READER.h, 0).applyMatrix4(reader.mesh.matrixWorld).project(camera!);
          return [((v.x + 1) / 2) * size.width, ((1 - v.y) / 2) * size.height];
        };
        const [x0, y0] = corner(-0.5, 0.5);
        const [x1, y1] = corner(0.5, -0.5);
        l.readerEl.style.transform = `translate(${Math.min(x0, x1).toFixed(1)}px, ${Math.min(y0, y1).toFixed(1)}px)`;
        l.readerEl.style.width = `${Math.abs(x1 - x0).toFixed(1)}px`;
        l.readerEl.style.height = `${Math.abs(y1 - y0).toFixed(1)}px`;
      }

      // Looking closer takes the pass out of the slot
      if (l.closer && sim.phase === "held") sim.release();
      if (l.closer && sim.phase !== "hidden" && !sim.grab) placePresent();
      else if (!l.closer) sim.present = null;
      sim.step(dt);
      paper.update();

      // Dropped paper can land below the window; the view follows it down
      if (!sim.grab && camera) {
        const { width: W, height: H } = size;
        const r = frameOf(W, H);
        let lowest = -Infinity;
        if (sim.phase === "free" && !l.closer && down > 0.5)
          for (let i = 0; i < sim.count; i += 5) lowest = Math.max(lowest, ((1 - sim.point(i, v).project(camera).y) / 2) * H);
        const want = lowest === -Infinity ? 0 : THREE.MathUtils.clamp(lowest + pan - (r.y + r.h - 26), 0, H * 0.34);
        pan += (want - pan) * (1 - Math.exp(-dt * 2.5));
      }

      held += ((sim.grab ? 1 : 0) - held) * Math.min(1, dt * 14);
      paper.setGrab(held);

      const printing = l.stage === "printing";
      glow.value = printing ? 0.72 + Math.sin(seconds * 14) * 0.28 : l.stage === "take" ? 0.65 + Math.sin(seconds * 3) * 0.25 : 0.55;
      if (l.data) {
        crt.update(l.stage, l.data, seconds, dt, progress, fonts, still, l.form);
      }
    },

    /** Pointer on the paper. Returns how to end listening */
    listen(host: HTMLElement) {
      const point = new THREE.Vector3();
      const hit = new THREE.Vector3();
      const plane = new THREE.Plane();
      const ray = new THREE.Ray();
      let pointer = -1;
      // A press that stays put and is short is a click: it brings the pass up to look at
      const press = { x: 0, y: 0, time: 0, moved: false, wasCloser: false };

      const toRay = (e: { clientX: number; clientY: number }) => {
        const box = host.getBoundingClientRect();
        const cam = camera!;
        ray.origin.copy(cam.position);
        ray.direction
          .set(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2, 0.5)
          .unproject(cam)
          .sub(cam.position)
          .normalize();
      };
      /** The point of the sheet under the pointer, if it is on the sheet */
      const under = (e: { clientX: number; clientY: number }) => {
        if (!camera || sim.phase === "hidden") return -1;
        const box = host.getBoundingClientRect();
        const reach = Math.max(26, (box.height / 40) * (sim.present ? 2.4 : 1));
        let [best, bestD] = [-1, reach * reach];
        for (let i = 0; i < sim.count; i++) {
          sim.point(i, point).project(camera);
          const [x, y] = [box.left + ((point.x + 1) / 2) * box.width, box.top + ((1 - point.y) / 2) * box.height];
          const d = (x - e.clientX) ** 2 + (y - e.clientY) ** 2;
          // Not what is still inside the machine
          if (d < bestD && sim.p[i * 3 + 2] > 0.405) [best, bestD] = [i, d];
        }
        return best;
      };

      const down = (e: PointerEvent) => {
        if (e.button !== 0 || pointer !== -1) return;
        const at = under(e);
        if (at < 0 || !camera) return;
        pointer = e.pointerId;
        host.setPointerCapture(e.pointerId);
        sim.point(at, hit);
        camera.getWorldDirection(plane.normal);
        // Taking hold lifts the paper a little towards you
        hit.addScaledVector(plane.normal, -LIFT);
        plane.setFromNormalAndCoplanarPoint(plane.normal, hit);
        sim.hold(at, hit);
        Object.assign(press, { x: e.clientX, y: e.clientY, time: e.timeStamp, moved: false, wasCloser: !!link?.closer });
        if (link?.closer) closeUp(link, false);
        paper.grabAt.set(...sim.uvOf(at));
        host.style.cursor = "grabbing";
      };
      const move = (e: PointerEvent) => {
        if (e.pointerId === pointer) {
          if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) press.moved = true;
          toRay(e);
          if (ray.intersectPlane(plane, hit)) sim.moveHold(hit);
        } else if (pointer === -1 && e.pointerType === "mouse") host.style.cursor = under(e) >= 0 ? "grab" : "";
      };
      const up = (e: PointerEvent) => {
        if (e.pointerId !== pointer) return;
        pointer = -1;
        sim.letGo();
        host.style.cursor = "";
        const printed = link?.stage === "take" || link?.stage === "done";
        if (link && printed && e.type === "pointerup" && !press.moved && !press.wasCloser && e.timeStamp - press.time < 320) closeUp(link, true);
      };
      // On a phone a touch on the paper must not scroll the page
      const touch = (e: TouchEvent) => {
        if (pointer !== -1 && e.cancelable) e.preventDefault();
      };
      const key = (e: KeyboardEvent) => {
        if (e.key === "Escape" && link?.closer) closeUp(link, false);
      };
      host.addEventListener("pointerdown", down);
      host.addEventListener("pointermove", move);
      host.addEventListener("pointerup", up);
      host.addEventListener("pointercancel", up);
      host.addEventListener("touchstart", touch, { passive: false });
      host.addEventListener("touchmove", touch, { passive: false });
      window.addEventListener("keydown", key);
      return () => {
        host.removeEventListener("pointerdown", down);
        host.removeEventListener("pointermove", move);
        host.removeEventListener("pointerup", up);
        host.removeEventListener("pointercancel", up);
        host.removeEventListener("touchstart", touch);
        host.removeEventListener("touchmove", touch);
        window.removeEventListener("keydown", key);
      };
    },
  };
}
