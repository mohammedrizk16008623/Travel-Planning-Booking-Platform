// Everything in the checkout's 3D scene: the kiosk in the site's toon paint, its
// screen, the paper, the camera, and the hand on the paper. React only
// starts it; from then on it runs from the canvas's frame loop.
import type { RootState } from "@react-three/fiber";
import { abs, clamp, color, float, fwidth, mix, mx_noise_float, normalLocal, positionLocal, smoothstep, sqrt, texture, uniform, vec3 } from "three/tsl";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import * as THREE from "three/webgpu";
import { makeCrt } from "./crtScreen";
import { PASS, READER, SCREEN, SIGN } from "./kioskShape";
import { makePaper, PaperSim } from "./paperPass";
import { drawPass, drawReader, drawSign, PASS_PX, pageFonts, SCREEN_FIELDS, SCREEN_PX, type Fonts, type PassData, type ScreenForm, type ScreenState } from "./passArt";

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
  /** Stand the machine in a room drawn behind the canvas (the flight
   * booking's terminal hall) instead of following the page between its
   * screen and its slot: square to the room, seen with the room's own
   * perspective, first whole, standing on its floor (`stand`), then walked
   * up to (`near`) until its screen is big enough to use; it looks down at
   * the slot by itself once the pass prints */
  whole?: boolean;
  /** Where the machine stands in the window, as shares of the window's
   * size: its base's height, its own height and its middle across; and the
   * room picture's vanishing point (`vp`), where the camera looks */
  stand?: { base: number; tall: number; x: number; vp: { x: number; y: number } };
  /** 0 standing back from it, 1 walked up to it (eased by the scene) */
  near?: number;
  /** Each frame while standing in the room: how many times closer the camera
   * is than where it stood back, and where the machine's screen is in the
   * window (shares of its size), the point it walks straight towards; for
   * moving the room's picture with it */
  onWalk?: (closer: number, at: { x: number; y: number }) => void;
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
// Or standing in a room (KioskLink.whole), looking straight into the room,
// then walked up to: straight towards its screen, the whole view growing
// round it by WALK_IN (the room's picture as well, by the page)
const KIOSK_TALL = 1.67;
const WALK_TO = new THREE.Vector3(0, SCREEN.y, 0);
const WALK_IN = 2.3;
// How fast it walks up (per second)
const WALK = 1.4;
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

  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const part = o as THREE.Mesh;
    if (!part.isMesh) return;
    const name = (part.material as THREE.Material).name;
    const geometry = part.geometry.clone().applyMatrix4(part.matrixWorld);
    group.add(new THREE.Mesh(geometry, material(name)));
    if (name === "glow" || name === "steel") return;
    if (part.parent?.name === "hardware" || o.name === "hardware") return;
    const bare = new THREE.BufferGeometry();
    bare.setAttribute("position", geometry.attributes.position);
    bare.setIndex(geometry.index);
    const welded = mergeVertices(bare, 1e-4);
    welded.computeVertexNormals();
    group.add(new THREE.Mesh(welded, ink));
  });
  return { group, glow };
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

export function makeKioskRig(model: THREE.Object3D) {
  let link: KioskLink | null = null;
  const { group: kiosk, glow } = paintKiosk(model);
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
  /** How far it has walked up to the machine (KioskLink.near, eased) */
  let walked = 0;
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
  const stood = new THREE.Vector3();

  const placeCamera = () => {
    if (!camera) return;
    const { width: W, height: H } = size;
    const aspect = W / H;
    if (link?.whole) {
      // Where the camera stands to see the machine where the room has it:
      // pixels per metre at the machine, its eye height and how far to its
      // left from the vanishing point, its distance from the focal length
      const st = link.stand ?? { base: 0.92, tall: 0.55, x: 0.5, vp: { x: 0.3, y: 0.5 } };
      const perMetre = (st.tall * H) / KIOSK_TALL;
      const far = stood.set(-((st.x - st.vp.x) * W) / perMetre, ((st.base - st.vp.y) * H) / perMetre, H / PER / perMetre);
      // Walked up: closer along the line to its screen
      const e = THREE.MathUtils.smootherstep(walked, 0, 1);
      camera.position.copy(WALK_TO).addScaledVector(far.sub(WALK_TO), 1 / WALK_IN ** e);
      link.onWalk?.(WALK_IN ** e, { x: st.x, y: st.base - (st.tall * SCREEN.y) / KIOSK_TALL });
      focus.copy(camera.position).setZ(camera.position.z - 1);
      let [offX, offY] = [(0.5 - st.vp.x) * W, (0.5 - st.vp.y) * H];
      // Printing: looking down at the slot instead
      const d = THREE.MathUtils.smootherstep(down, 0, 1);
      if (d > 0) {
        from.copy(AT_SLOT.at).addScaledVector(AT_SLOT.from, AT_SLOT.tall(aspect) / PER);
        camera.position.lerp(from, d);
        focus.lerp(AT_SLOT.at, d);
        [offX, offY] = [offX * (1 - d), offY * (1 - d)];
      }
      camera.up.set(0, 1, 0);
      camera.lookAt(focus);
      camera.setViewOffset(W, H, offX, offY + pan, W, H);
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
  const overPicture = (el: HTMLElement | null, box: { x: number; y: number; w: number; h: number }, on: boolean) => {
    if (!el) return;
    el.style.display = on ? "block" : "none";
    if (!on) return;
    // (All four corners: from the side, the box is not square on to the view)
    const corners = [onGlass(box.x, box.y), onGlass(box.x + box.w, box.y), onGlass(box.x, box.y + box.h), onGlass(box.x + box.w, box.y + box.h)];
    const [x0, y0] = [Math.min(...corners.map((c) => c[0])), Math.min(...corners.map((c) => c[1]))];
    const [x1, y1] = [Math.max(...corners.map((c) => c[0])), Math.max(...corners.map((c) => c[1]))];
    el.style.width = `${(x1 - x0).toFixed(1)}px`;
    el.style.height = `${(y1 - y0).toFixed(1)}px`;
    el.style.transform = `translate(${x0.toFixed(1)}px, ${y0.toFixed(1)}px)`;
  };

  // Held up to the camera, flat, filling most of the free space
  const v = new THREE.Vector3();
  const present = { centre: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() };
  const placePresent = () => {
    if (!camera) return;
    const { width: W, height: H } = size;
    const r = frameOf(W, H);
    const per = PER;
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
      if (l.whole) walked = still ? (l.near ?? 0) : THREE.MathUtils.damp(walked, l.near ?? 0, WALK, dt);
      down = still ? wanted : THREE.MathUtils.damp(down, wanted, FOLLOW, dt);
      if (Math.abs(down - wanted) < 0.0005) down = wanted;
      if (low !== down > 0.5) {
        low = down > 0.5;
        l.onLow(low);
      }
      placeCamera();
      crt.mesh.updateWorldMatrix(true, false);
      // (In a room, once walked up to it)
      const atForm = l.stage === "idle" && down < 0.04 && (!l.whole || walked > 0.9);
      overPicture(l.nameEl, SCREEN_FIELDS.name, atForm);
      overPicture(l.payEl, SCREEN_FIELDS.pay, atForm);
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
