// FLT-28: one cabin of the plane, built from the backend's seat map
// (GET /api/flight-bookings/:id/seats) out of the cabin model's own seats
// (public/models/contrail-cabin.glb). It stands on the plane's own floor where
// the chosen class is, in place of the model's seats, and as the other
// classes shrink out of its way (cabinCut's fold) the class opens out along
// the plane, its rows popping up one after another until every row of the
// flight is there.
//
// Model space, metres: x along the plane (nose towards -x), y up, z across
// (A on the port side, +z). Every seat is one instance of the model's seat
// meshes, so a 300-seat cabin is still a few draw calls; each instance's
// colours say free, taken, picked for another passenger of this booking, or
// the seat of the passenger being seated now.
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { attribute, color, dot, float, mix, normalLocal, positionLocal, smoothstep, vec3 } from "three/tsl";
import * as THREE from "three/webgpu";

import { CABIN_SPANS } from "@/components/scene/cabinCut";
import { CABIN_ZONES, CX, type CabinId } from "@/components/scene/cabinShape";

import type { SeatMap, SeatShow } from "./types";

/** The cabin floor's height and the fuselage's radius (model space) */
const FLOOR = -0.75;
const SKIN = 2.1;
/** Seats are packed from the lining inwards up to here, either side */
const EDGE = 1.8;
const AISLE = 0.42;
/** Space before the first row and after the last */
const END = 0.9;
/** Rows are never squeezed closer than this share of their pitch */
const TIGHTEST = 0.82;
/** How far past the open length a row starts to pop up, and over how much:
 * tight enough that, before the class opens, only the rows the model has
 * there are up */
const POP = { lead: 0.1, over: 0.6 };

/** The model's seat for each class, its row pitch, whether it comes in a
 * left and a right hand (side table on one side), and how far neighbours
 * share an armrest */
const CLASS: Record<string, { node: string; pitch: number; handed: boolean; overlap: number }> = {
  First: { node: "first_0", pitch: 1.45, handed: true, overlap: 0 },
  Business: { node: "business_0", pitch: 1.25, handed: true, overlap: 0 },
  "Premium Economy": { node: "premium_00", pitch: 1.0, handed: false, overlap: 0.04 },
  Economy: { node: "economy_00", pitch: 0.8, handed: false, overlap: 0.04 },
};
/** The names the cabin model gives its seats of each class (economy_00...) */
const BUILT: Record<string, string> = {
  First: "first_",
  Business: "business_",
  "Premium Economy": "premium_",
  Economy: "economy_",
};
const ZONE_OF: Record<string, CabinId> = {
  First: "first",
  Business: "business",
  "Premium Economy": "premium_economy",
  Economy: "economy",
};

// The cabin model's colours and shading, as cabinCut draws them
const PALETTE: Record<string, string> = {
  navy: "#2D3A73",
  peri: "#5C6CAE",
  cream: "#F6EAD6",
  magenta: "#E2287E",
  woodtop: "#E0AE72",
  glow: "#FFE7A8",
  dark: "#242A4A",
};
const SHADE_TINT = "#8E87C0";
const SEAT_SHADE = 0.36;
const INK = "#2B3150";
const INK_W = 0.024;
const UNSHADED = new Set(["glow"]);
const LIGHT = new THREE.Vector3(-0.25, 0.75, -0.6).normalize();
// What a seat's state does to its colours: the upholstery takes the state,
// everything round it stays
const UPHOLSTERY = new Set(["navy", "peri"]);
const TAKEN = new THREE.Color("#D9CFDF");
const WHITE = new THREE.Color("#FFFFFF");
const PICKED = new THREE.Color("#B8236F");
const CURRENT = new THREE.Color("#E2287E");
const LIFT_OF: Record<SeatShow, number> = { free: 0, hover: 0.1, taken: 0, picked: 0, current: 0.2 };

export type Deck = ReturnType<typeof makeDeck>;

type Part = { name: string; geometry: THREE.BufferGeometry };
type Proto = { parts: Part[]; box: THREE.Box3 };

/** A seat object of the cabin model, as geometry about its own origin (on
 * the floor under its middle) */
function protoOf(cabin: GLTF, name: string): Proto | null {
  const obj = cabin.scene.getObjectByName(name);
  if (!obj) return null;
  cabin.scene.updateMatrixWorld(true);
  const inverse = obj.matrixWorld.clone().invert();
  const parts: Part[] = [];
  const box = new THREE.Box3();
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", mesh.geometry.getAttribute("position").clone());
    g.setAttribute("normal", mesh.geometry.getAttribute("normal").clone());
    if (mesh.geometry.index) g.setIndex(mesh.geometry.index.clone());
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld));
    g.computeBoundingBox();
    box.union(g.boundingBox!);
    parts.push({ name: (mesh.material as THREE.Material).name, geometry: g });
  });
  return parts.length ? { parts, box } : null;
}

/** Where the cabin model has a class's own seats: its rows (model x, nose
 * first) and the seats across each side, window first (+z, then -z) */
function builtSeats(cabin: GLTF, prefix: string) {
  const rows = new Set<number>();
  const plus = new Set<number>();
  const minus = new Set<number>();
  cabin.scene.updateMatrixWorld(true);
  const p = new THREE.Vector3();
  cabin.scene.traverse((o) => {
    if (!o.name.startsWith(prefix) || o.parent?.name.startsWith(prefix)) return;
    o.getWorldPosition(p);
    const mm = (v: number) => Math.round(v * 1000) / 1000;
    rows.add(mm(p.x));
    (p.z > 0 ? plus : minus).add(mm(p.z));
  });
  return {
    rows: [...rows].sort((a, b) => a - b),
    plus: [...plus].sort((a, b) => b - a),
    minus: [...minus].sort((a, b) => a - b),
  };
}

const lit = () => smoothstep(-0.12, -0.02, dot(normalLocal, vec3(LIGHT.x, LIGHT.y, LIGHT.z)));

/** Overshoots a little before it settles, like a spring */
function backOut(t: number) {
  const c = 1.70158;
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
}

/** `room`: the most the class can open out to along the plane (metres); its
 * rows close up (to TIGHTEST of their pitch) to fit */
export function makeDeck(map: SeatMap, cabin: GLTF, room: number) {
  const spec = CLASS[map.cabinClass] ?? CLASS.Economy;
  const zone = CABIN_ZONES.find((z) => z.id === (ZONE_OF[map.cabinClass] ?? "economy"))!;
  const gaps = Math.max(map.rows.length - 1, 0);
  const pitch = gaps ? THREE.MathUtils.clamp((room - END * 2) / gaps, spec.pitch * TIGHTEST, spec.pitch) : spec.pitch;
  const length = END * 2 + gaps * pitch;

  const disposables: { dispose(): void }[] = [];
  const root = new THREE.Group();
  root.name = "seat-deck";
  root.position.set((zone.from + zone.to) / 2 - CX, FLOOR, 0);

  // ------------------------------------------------------------- the seats
  const letters = map.seatLetters.split("");
  const half = Math.ceil(letters.length / 2);
  const protos = new Map<string, Proto>();
  const protoFor = (name: string) => {
    if (!protos.has(name)) {
      const p = protoOf(cabin, name);
      if (p) protos.set(name, p);
    }
    return protos.get(name) ?? null;
  };
  // Window to aisle on each side: A.. on +z, ..F on -z
  const sides: { sign: number; letters: string[] }[] = [
    { sign: 1, letters: letters.slice(0, half) },
    { sign: -1, letters: letters.slice(half).reverse() },
  ];
  const handOf = (sign: number, k: number) => {
    if (!spec.handed) return spec.node;
    // The window seat's side table on the window side, the next one's on the aisle
    const windowHand = sign > 0 ? "L" : "R";
    const aisleHand = sign > 0 ? "R" : "L";
    return spec.node + (k % 2 === 0 ? windowHand : aisleHand);
  };
  // Where the model has this class's seats: when the flight's rows have as
  // many seats either side, they take the model's places across (and its
  // size), so nothing jumps as the deck takes over from the model
  const built = builtSeats(cabin, BUILT[map.cabinClass] ?? BUILT.Economy);
  const asBuilt = built.plus.length === sides[0].letters.length && built.minus.length === sides[1].letters.length;
  // Otherwise one scale for the class, so a full row fits the plane's own width
  let widest = 0;
  for (const side of sides) {
    let w = 0;
    side.letters.forEach((_, k) => {
      const p = protoFor(handOf(side.sign, k));
      if (p) w += p.box.max.z - p.box.min.z - (k > 0 ? spec.overlap : 0);
    });
    widest = Math.max(widest, w);
  }
  const s = asBuilt || widest <= 0 ? 1 : Math.min(1, (2 * EDGE - AISLE) / (2 * widest));
  const sy = Math.sqrt(s);
  const zOf = new Map<string, { z: number; proto: string }>();
  for (const side of sides) {
    let edge = EDGE;
    side.letters.forEach((letter, k) => {
      const name = handOf(side.sign, k);
      const p = protoFor(name);
      if (!p) return;
      const z = asBuilt ? (side.sign > 0 ? built.plus : built.minus)[k] : side.sign > 0 ? edge - p.box.max.z * s : -edge - p.box.min.z * s;
      zOf.set(letter, { z, proto: name });
      edge -= (p.box.max.z - p.box.min.z - spec.overlap) * s;
    });
  }

  // Rows at their pitch about the middle, row 1 towards the nose. Each pops
  // up once the class has opened out far enough to hold it. Before it opens
  // they are slid (`shift`) onto the model's own rows where it has them, the
  // middle one on the model's middle one, and settle back about the middle
  // as the class opens out
  const span = CABIN_SPANS.find((x) => x.id === zone.id)!;
  const base = -length / 2 + END;
  let shift = 0;
  if (built.rows.length) {
    const mid = built.rows[Math.floor(built.rows.length / 2)] - (span.from + span.to) / 2;
    const r = THREE.MathUtils.clamp(Math.round((mid - base) / pitch), 0, gaps);
    shift = mid - (base + r * pitch);
  }
  const state = { open: -1, centre: 0, settle: -1, bounds: true };
  const rowX = (r: number) => base + shift * (1 - state.settle) + r * pitch;
  const rowOn = new Float32Array(map.rows.length);

  type Seat = { label: string; row: number; z: number; group: number; slot: number };
  type Group = { proto: string; count: number; parts: THREE.InstancedMesh[]; tones: THREE.InstancedBufferAttribute[]; names: string[]; hull: THREE.InstancedMesh | null };
  const seats: Seat[] = [];
  const groups: Group[] = [];
  const groupIndex = new Map<string, number>();
  map.rows.forEach((row, r) => {
    for (const st of row.seats) {
      const letter = st.seat.replace(/^\d+/, "");
      const at = zOf.get(letter);
      if (!at) continue;
      if (!groupIndex.has(at.proto)) {
        groupIndex.set(at.proto, groups.length);
        groups.push({ proto: at.proto, count: 0, parts: [], tones: [], names: [], hull: null });
      }
      const g = groupIndex.get(at.proto)!;
      seats.push({ label: st.seat, row: r, z: at.z, group: g, slot: groups[g].count++ });
    }
  });

  const seatMats = new Map<string, THREE.MeshBasicNodeMaterial>();
  const seatMat = (name: string) => {
    let m = seatMats.get(name);
    if (!m) {
      m = new THREE.MeshBasicNodeMaterial();
      const base = attribute("tone", "vec3");
      m.colorNode = UNSHADED.has(name) ? base : mix(mix(base, color(SHADE_TINT), float(SEAT_SHADE)), base, lit());
      seatMats.set(name, m);
      disposables.push(m);
    }
    return m;
  };
  const inkMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  inkMat.colorNode = color(INK);
  inkMat.positionNode = positionLocal.add(normalLocal.mul(INK_W / s));
  disposables.push(inkMat);
  const pickable: THREE.InstancedMesh[] = [];
  const owner = new Map<THREE.Object3D, number>();
  groups.forEach((group, gi) => {
    const proto = protoFor(group.proto)!;
    for (const part of proto.parts) {
      const geometry = part.geometry.clone();
      const tone = new THREE.InstancedBufferAttribute(new Float32Array(group.count * 3), 3);
      tone.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute("tone", tone);
      const mesh = new THREE.InstancedMesh(geometry, seatMat(part.name), group.count);
      mesh.frustumCulled = false;
      mesh.name = "seat";
      root.add(mesh);
      group.parts.push(mesh);
      group.tones.push(tone);
      group.names.push(part.name);
      pickable.push(mesh);
      owner.set(mesh, gi);
      disposables.push(geometry);
    }
    const bare = mergeGeometries(
      proto.parts.map((p) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", p.geometry.getAttribute("position"));
        if (p.geometry.index) g.setIndex(p.geometry.index);
        return g;
      }),
      false,
    );
    if (bare) {
      const hullGeo = mergeVertices(bare, 1e-3);
      hullGeo.computeVertexNormals();
      bare.dispose();
      const hull = new THREE.InstancedMesh(hullGeo, inkMat, group.count);
      hull.frustumCulled = false;
      hull.renderOrder = -1;
      root.add(hull);
      group.hull = hull;
      disposables.push(hullGeo);
    }
  });
  for (const proto of protos.values()) proto.parts.forEach((part) => part.geometry.dispose());

  const index = new Map(seats.map((seat, i) => [seat.label, i]));
  const shown: (SeatShow | null)[] = seats.map(() => null);
  const lift = new Float32Array(seats.length);
  const target = new Float32Array(seats.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const k = new THREE.Vector3();
  const c = new THREE.Color();

  const place = (i: number) => {
    const seat = seats[i];
    const grow = Math.max(rowOn[seat.row], 1e-4);
    p.set(rowX(seat.row), 0.012 + lift[i], seat.z);
    k.set(s * grow, sy * grow, s * grow);
    m.compose(p, q, k);
    const group = groups[seat.group];
    for (const mesh of group.parts) mesh.setMatrixAt(seat.slot, m);
    group.hull?.setMatrixAt(seat.slot, m);
  };
  const flush = () => {
    for (const group of groups) {
      for (const mesh of group.parts) mesh.instanceMatrix.needsUpdate = true;
      if (group.hull) group.hull.instanceMatrix.needsUpdate = true;
    }
    state.bounds = true;
  };
  const paintSeat = (i: number, show: SeatShow) => {
    const seat = seats[i];
    const group = groups[seat.group];
    group.names.forEach((name, j) => {
      c.set(PALETTE[name] ?? PALETTE.cream);
      if (show === "taken") c.lerp(TAKEN, 0.8);
      else if (show === "hover") c.lerp(WHITE, 0.28);
      else if (show === "picked" && UPHOLSTERY.has(name)) c.copy(PICKED);
      else if (show === "current") {
        if (UPHOLSTERY.has(name)) c.copy(CURRENT);
        else if (name === "cream") c.set(PALETTE.glow);
      }
      c.toArray(group.tones[j].array, seat.slot * 3);
      group.tones[j].needsUpdate = true;
    });
  };
  seats.forEach((_, i) => paintSeat(i, "free"));

  const ray = new THREE.Raycaster();
  const hits: THREE.Intersection[] = [];

  const deck = {
    root,
    /** The class it stands in for */
    zone: zone.id,
    /** Opened out: its length, its middle (in its own x) and its half-width */
    length,
    middle: 0,
    across: SKIN,
    /** Each row's number, where it is along x, and how far it has popped up (0-1) */
    rows: map.rows.map((row, r) => ({
      row: row.row,
      get x() {
        return rowX(r);
      },
      on: () => rowOn[r],
    })),
    /** Where a seat is, in the deck's own space */
    at: (seat: string) => {
      const i = index.get(seat);
      return i === undefined ? null : new THREE.Vector3(rowX(seats[i].row), 0, seats[i].z);
    },
    /** How long a stretch of the plane the class has opened out to (metres),
     * and which of its rows (deck x) are in the middle of it: the rows inside
     * it are up. When the rows are longer than the stretch they scroll
     * through it. `settle`, 0 to 1 as the class opens: at 0 the rows stand
     * on the model's own */
    set(open: number, centre = 0, settle = 1) {
      if (open === state.open && centre === state.centre && settle === state.settle) return;
      state.open = open;
      state.centre = centre;
      state.settle = settle;
      for (let r = 0; r < rowOn.length; r++) {
        const t = THREE.MathUtils.clamp((open / 2 - Math.abs(rowX(r) - centre) + POP.lead) / POP.over, 0, 1);
        rowOn[r] = t <= 0 ? 0 : t >= 1 ? 1 : backOut(t);
      }
      for (let i = 0; i < seats.length; i++) place(i);
      flush();
    },
    /** Colours each seat; the one being seated (and the one under the
     * pointer) rise on their own over a few frames */
    show(of: (seat: string) => SeatShow) {
      seats.forEach((seat, i) => {
        const st = of(seat.label);
        target[i] = LIFT_OF[st];
        if (st !== shown[i]) {
          shown[i] = st;
          paintSeat(i, st);
        }
      });
    },
    step(dt: number) {
      let moved = false;
      for (let i = 0; i < seats.length; i++) {
        const d = target[i] - lift[i];
        if (Math.abs(d) < 0.001) continue;
        lift[i] += d * Math.min(1, dt * 14);
        place(i);
        moved = true;
      }
      if (moved) flush();
    },
    /** The seat under a pointer ray, or null */
    pick(origin: THREE.Vector2, camera: THREE.Camera) {
      if (state.bounds) {
        state.bounds = false;
        for (const mesh of pickable) mesh.computeBoundingSphere();
      }
      ray.setFromCamera(origin, camera);
      hits.length = 0;
      ray.intersectObjects(pickable, false, hits);
      const hit = hits.find((h) => h.instanceId !== undefined);
      if (!hit) return null;
      const g = owner.get(hit.object);
      return seats.find((x) => x.group === g && x.slot === hit.instanceId)?.label ?? null;
    },
    dispose() {
      root.removeFromParent();
      for (const group of groups) {
        group.parts.forEach((mesh) => mesh.dispose());
        group.hull?.dispose();
      }
      disposables.forEach((d) => d.dispose());
    },
  };
  deck.set(span.to - span.from, 0, 0);
  return deck;
}
