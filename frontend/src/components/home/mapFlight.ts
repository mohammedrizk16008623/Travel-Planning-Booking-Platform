import * as THREE from "three/webgpu";
import type { TopView } from "@/components/scene/cabinCut";
import { cabinAt } from "./cabinFit";
import { MAP_AIRLINER, cabinMotion, mapPlane, type MapPlaneFrame } from "./mapPlaneState";
import { getTrip } from "./trip";

const { length: LENGTH, middle: MIDDLE, look: LOOK, outlinePx: INK } = MAP_AIRLINER;
const FAR = 2000;
const turnBetween = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const { lerp } = THREE.MathUtils;

export function makeMapFlight(camera: THREE.OrthographicCamera) {
  const turned = new THREE.Group();
  turned.rotation.order = "YZX";
  const centred = new THREE.Group();
  turned.add(centred);
  const topView = { current: { open: 0, hover: null, chosen: "economy" } as TopView };
  const ink = { current: INK };

  const pointer = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  const inverse = new THREE.Matrix4();
  const seatPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const point = new THREE.Vector3();
  let width = 0;
  let height = 0;
  let lastHeading = NaN;
  let bank = 0;
  let lastLook = NaN;
  const pick = (x: number, y: number) => {
    centred.updateWorldMatrix(true, false);
    inverse.copy(centred.matrixWorld).invert();
    pointer.set(2 * x / width - 1, 1 - 2 * y / height);
    ray.setFromCamera(pointer, camera);
    ray.ray.applyMatrix4(inverse);
    return ray.ray.intersectPlane(seatPlane, point) ? cabinAt(point.x, point.z) : null;
  };

  const frameCamera = (w: number, h: number) => {
    if (w === width && h === height) return;
    width = w;
    height = h;
    camera.left = -w / 2;
    camera.right = w / 2;
    camera.top = h / 2;
    camera.bottom = -h / 2;
    camera.updateProjectionMatrix();
  };

  const aimCamera = (look: number, sin: number, cos: number) => {
    if (lastLook === look) return;
    lastLook = look;
    camera.up.set(0, cos, -sin);
    camera.position.set(0, FAR * sin, FAR * cos);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
  };

  // Keep the whole aircraft in view while compiling its materials.
  const prepareCamera = () => {
    frameCamera(2 * LENGTH, 2 * LENGTH);
    aimCamera(LOOK, Math.sin(LOOK), Math.cos(LOOK));
  };

  const pose = ({ dt, seconds, width: w, height: h, still }: MapPlaneFrame) => {
    frameCamera(w, h);
    const { heading, high, bob, length } = mapPlane;
    const rest = cabinMotion.rest;
    const progress = rest ? cabinMotion.amount : 0;
    const look = lerp(LOOK, Math.PI / 2, progress);
    const sin = Math.sin(look);
    const cos = Math.cos(look);
    aimCamera(look, sin, cos);

    // Use the same bank and pitch for the whole move, including its return.
    const turn = Number.isNaN(lastHeading) ? 0 : turnBetween(lastHeading, heading) / Math.max(dt, 0.001);
    lastHeading = heading;
    bank = THREE.MathUtils.damp(bank, THREE.MathUtils.clamp(turn * 0.5, -0.6, 0.6), 5, dt);
    const roll = still ? 0 : -bank + 0.035 * Math.sin(seconds * 1.9) + 0.02 * Math.sin(seconds * 4.3 + 1);
    const pitch = still ? 0 : -(0.3 * high + 0.02 * Math.sin(seconds * 1.3 + 2));
    const cabinRoll = THREE.MathUtils.clamp(roll, -0.18, 0.18);
    const cabinPitch = THREE.MathUtils.clamp(pitch, -0.10, 0.10);
    const cabinHeading = (rest?.heading ?? heading) + cabinRoll * 0.25;
    const fromYaw = Math.PI - Math.atan2(Math.sin(heading) / Math.sin(LOOK), Math.cos(heading));
    const toYaw = Math.PI - cabinHeading;
    turned.rotation.set(lerp(roll, cabinRoll, progress), fromYaw + turnBetween(fromYaw, toYaw) * progress, lerp(pitch, cabinPitch, progress));

    const mapScale = length / LENGTH;
    const scale = rest ? mapScale * (rest.scale / mapScale) ** progress : mapScale;
    const x = rest ? lerp(mapPlane.x, rest.x, progress) : mapPlane.x;
    const y = rest ? lerp(mapPlane.y, rest.y + bob * 2, progress) : mapPlane.y;
    const middle = lerp(MIDDLE, rest?.middle ?? MIDDLE, progress);
    const sy = height / 2 - y;
    turned.position.set(x - width / 2, cos * sy, -sin * sy);
    turned.scale.setScalar(scale);
    centred.position.x = -middle;
    ink.current = INK / scale;

    if (progress > 0) {
      const facing = heading + turnBetween(heading, cabinHeading) * progress;
      const back = (MIDDLE - middle) * scale;
      Object.assign(mapPlane.lift, { x: x - back * Math.cos(facing), y: y - back * Math.sin(facing), length: scale * LENGTH, heading: facing });
    }
    cabinMotion.pick = cabinMotion.progress > 0.9 ? pick : null;

    const top = topView.current;
    top.open = THREE.MathUtils.smoothstep(cabinMotion.progress, 0.31, 0.85);
    top.hover = cabinMotion.hover;
    top.chosen = getTrip().cabin;
  };

  return { turned, centred, topView, ink, pose, prepareCamera };
}
