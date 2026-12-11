// FLT-28: the inside of one cabin, built from the backend's seat map
// (GET /api/flight-bookings/:id/seats), seen from above. Rows run along x with
// the nose towards +x, seat letters across z (A on the port side, -z), and an
// aisle down the middle. Every seat is one instance of a few shared meshes, so
// a 300-seat cabin is still a handful of draw calls; the instance colours say
// free, taken, picked by another passenger of this booking, or the seat of the
// passenger being seated now.
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import * as THREE from "three/webgpu";

import type { SeatMap, SeatShow } from "./types";

/** Row pitch and seat size per cabin (metres); wider and roomier up front */
const PITCH: Record<string, number> = { First: 1.9, Business: 1.55, "Premium Economy": 1.1, Economy: 0.92 };
const SEAT_W: Record<string, number> = { First: 0.9, Business: 0.78, "Premium Economy": 0.58, Economy: 0.52 };
const GAP = 0.06;
const AISLE = 0.95;
const WALL = 0.32;
/** Space before the first row and after the last */
const END = 1.4;

const INK = new THREE.Color("#2B3150");
const COLOURS: Record<SeatShow, [string, string]> = {
  free: ["#3B4884", "#27305F"],
  hover: ["#6273B8", "#3B4884"],
  taken: ["#D9CFDF", "#BDB2C9"],
  picked: ["#B8236F", "#8A1452"],
  current: ["#E2287E", "#B8236F"],
};

export type Deck = ReturnType<typeof makeDeck>;

/** Seat letters split either side of the aisle: ABC | DEF, AC | DF */
function sides(letters: string[]): [string[], string[]] {
  const half = Math.ceil(letters.length / 2);
  return [letters.slice(0, half), letters.slice(half)];
}

function box(w: number, h: number, d: number) {
  const g = new THREE.BoxGeometry(w, h, d, 1, 1, 1);
  g.deleteAttribute("uv");
  return mergeVertices(g);
}

export function makeDeck(map: SeatMap) {
  const pitch = PITCH[map.cabinClass] ?? PITCH.Economy;
  const seatW = SEAT_W[map.cabinClass] ?? SEAT_W.Economy;
  const letters = map.seatLetters.split("");
  const [port, starboard] = sides(letters);
  const across = (letters.length * (seatW + GAP) + AISLE) / 2 + WALL;
  const rows = map.rows.length;
  const length = END * 2 + (rows - 1) * pitch;

  /** Seat centre in deck space: row 1 nearest the nose (+x) */
  const zOf = new Map<string, number>();
  port.forEach((l, i) => zOf.set(l, -AISLE / 2 - (port.length - i - 0.5) * (seatW + GAP)));
  starboard.forEach((l, i) => zOf.set(l, AISLE / 2 + (i + 0.5) * (seatW + GAP)));
  const noseX = length / 2 - END;
  const xOfRow = (index: number) => noseX - index * pitch;

  const root = new THREE.Group();
  root.name = "seat-deck";

  // The floor, the aisle carpet, the side walls with their windows, the bulkheads
  const flat = (hex: string) => new THREE.MeshBasicMaterial({ color: hex });
  // The hull seen from above: cream skin round the cabin floor
  const skin = new THREE.Mesh(box(length + 6, 0.1, across * 2 + 1.6), flat("#F6EAD6"));
  skin.position.y = -0.16;
  const skinInk = new THREE.Mesh(box(length + 6.12, 0.08, across * 2 + 1.72), flat("#2D3A73"));
  skinInk.position.y = -0.2;
  root.add(skinInk, skin);
  const floor = new THREE.Mesh(box(length, 0.1, across * 2), flat("#5B4C80"));
  floor.position.y = -0.05;
  const aisle = new THREE.Mesh(box(length - 0.4, 0.02, AISLE * 0.82), flat("#7A6A9E"));
  aisle.position.y = 0.01;
  root.add(floor, aisle);
  const wallMat = flat("#F2DDBC");
  const wallTop = flat("#FBF0DC");
  const glass = flat("#9CCBEF");
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(box(length, 0.7, WALL), wallMat);
    wall.position.set(0, 0.35, side * (across - WALL / 2));
    const cap = new THREE.Mesh(box(length, 0.04, WALL + 0.04), wallTop);
    cap.position.set(0, 0.72, side * (across - WALL / 2));
    root.add(wall, cap);
    // One window a row, on the inner face
    const windows = new THREE.InstancedMesh(box(Math.min(0.42, pitch * 0.45), 0.34, 0.03), glass, rows);
    const m = new THREE.Matrix4();
    for (let r = 0; r < rows; r++) {
      m.makeTranslation(xOfRow(r) - pitch * 0.15, 0.42, side * (across - WALL - 0.012));
      windows.setMatrixAt(r, m);
    }
    root.add(windows);
  }
  for (const end of [-1, 1]) {
    const bulk = new THREE.Mesh(box(0.28, 0.9, across * 2 - WALL * 2), flat(end > 0 ? "#E2C9A6" : "#F7E8CF"));
    bulk.position.set(end * (length / 2 - 0.14), 0.45, 0);
    root.add(bulk);
  }

  // The seats: cushion and back, each with an ink shell behind it
  const labels: string[] = [];
  const centres: THREE.Vector3[] = [];
  map.rows.forEach((row, r) => {
    for (const s of row.seats) {
      const letter = s.seat.replace(/^\d+/, "");
      labels.push(s.seat);
      centres.push(new THREE.Vector3(xOfRow(r), 0, zOf.get(letter) ?? 0));
    }
  });
  const count = labels.length;
  const depth = Math.min(pitch * 0.62, seatW * 1.15);
  const cushionGeo = box(depth, 0.16, seatW);
  const backGeo = box(0.14, 0.46, seatW);
  const solid = new THREE.MeshBasicMaterial();
  const ink = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  const cushion = new THREE.InstancedMesh(cushionGeo, solid, count);
  const back = new THREE.InstancedMesh(backGeo, solid, count);
  const cushionInk = new THREE.InstancedMesh(cushionGeo, ink, count);
  const backInk = new THREE.InstancedMesh(backGeo, ink, count);
  cushion.name = "seat";
  back.name = "seat";
  root.add(cushionInk, backInk, cushion, back);

  const index = new Map(labels.map((l, i) => [l, i]));
  const shown: SeatShow[] = labels.map(() => "free");
  const lift = new Float32Array(count);
  const target = new Float32Array(count);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const fat = new THREE.Vector3(1.12, 1.22, 1.1);
  const p = new THREE.Vector3();
  const colour = new THREE.Color();

  const place = (i: number) => {
    const c = centres[i];
    const y = lift[i];
    p.set(c.x, 0.26 + y, c.z);
    m.compose(p, q, one);
    cushion.setMatrixAt(i, m);
    m.compose(p, q, fat);
    cushionInk.setMatrixAt(i, m);
    p.set(c.x - depth / 2 + 0.07, 0.42 + y, c.z);
    m.compose(p, q, one);
    back.setMatrixAt(i, m);
    m.compose(p, q, fat);
    backInk.setMatrixAt(i, m);
  };
  const paint = (i: number) => {
    const [top, side] = COLOURS[shown[i]];
    cushion.setColorAt(i, colour.set(top));
    back.setColorAt(i, colour.set(side));
  };
  for (let i = 0; i < count; i++) {
    place(i);
    paint(i);
  }
  for (const mesh of [cushion, back, cushionInk, backInk]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.frustumCulled = false;
  }
  cushion.instanceColor!.needsUpdate = true;
  back.instanceColor!.needsUpdate = true;

  const ray = new THREE.Raycaster();
  const hits: THREE.Intersection[] = [];

  return {
    root,
    length,
    across,
    rows: map.rows.map((row, r) => ({ row: row.row, x: xOfRow(r) })),
    /** Where a seat is, in deck space */
    at: (seat: string) => {
      const i = index.get(seat);
      return i === undefined ? null : centres[i];
    },
    /** Colours each seat; lifted seats rise on their own over a few frames */
    show(of: (seat: string) => SeatShow) {
      let changed = false;
      labels.forEach((label, i) => {
        const s = of(label);
        target[i] = s === "current" ? 0.16 : s === "hover" ? 0.09 : 0;
        if (s !== shown[i]) {
          shown[i] = s;
          paint(i);
          changed = true;
        }
      });
      if (changed) {
        cushion.instanceColor!.needsUpdate = true;
        back.instanceColor!.needsUpdate = true;
      }
    },
    step(dt: number) {
      let moved = false;
      for (let i = 0; i < count; i++) {
        const d = target[i] - lift[i];
        if (Math.abs(d) < 0.001) continue;
        lift[i] += d * Math.min(1, dt * 14);
        place(i);
        moved = true;
      }
      if (moved) for (const mesh of [cushion, back, cushionInk, backInk]) mesh.instanceMatrix.needsUpdate = true;
    },
    /** The seat under a pointer ray, or null */
    pick(origin: THREE.Vector2, camera: THREE.Camera) {
      ray.setFromCamera(origin, camera);
      hits.length = 0;
      ray.intersectObjects([cushion, back], false, hits);
      const hit = hits.find((h) => h.instanceId !== undefined);
      return hit ? labels[hit.instanceId!] : null;
    },
    dispose() {
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
      });
      [solid, ink, wallMat, wallTop, glass].forEach((mat) => mat.dispose());
    },
  };
}
