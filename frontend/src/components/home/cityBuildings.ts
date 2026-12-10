import type { GeoJSONFeature, Map as MapLibre, MapMovementEvent, MapSourceDataEvent } from "maplibre-gl";
import { tidyBuildings, type Tidied } from "./cityDuplicates";
import { loadHeights, measure, type Heights } from "./cityHeights";
import { paintFromPhoto } from "./cityPhoto";
import { OVERTURE_LAYERS, OVERTURE_SOURCE } from "./cityStyle";

export type BuildingFeatures = { layer: string; features: GeoJSONFeature[] };

const FRAME_BUDGET_MS = 5;
const INPUT_REST_MS = 130;

/** Refine the renderer's loaded buildings in short batches between map gestures. */
export function refineCityBuildings(map: MapLibre, code: string, inPhoto: () => boolean, onBuildings: () => void) {
  const tidied: Tidied = new Map();
  const measured = new Set<string | number>();
  const painted = new Set<string | number>();
  const colors = new Map<string | number, { layer: string; state: { roof: string; wall: string } }>();
  let heights: Heights | null = null;
  let dirty = true;
  let disposed = false;
  let interacting = false;
  let frame = 0;
  let inputRest = 0;
  let work: Generator<unknown, void, unknown> | undefined;

  const drawable = () => !disposed && !!map.getSource(OVERTURE_SOURCE);

  function schedule() {
    if (!frame && !inputRest && !interacting && (dirty || work || colors.size) && drawable()) {
      frame = requestAnimationFrame(step);
    }
  }

  function refresh() {
    dirty = true;
    schedule();
  }

  function* refine() {
    const layers: BuildingFeatures[] = [];
    for (const layer of OVERTURE_LAYERS) {
      const features = map.querySourceFeatures(OVERTURE_SOURCE, { sourceLayer: layer });
      if (layer === OVERTURE_LAYERS[0] && features.length) onBuildings();
      layers.push({ layer, features });
      yield;
    }
    if (heights) yield* measure(map, heights, OVERTURE_SOURCE, layers, measured);
    yield* tidyBuildings(map, OVERTURE_SOURCE, layers, tidied, heights);
    if (inPhoto()) {
      yield* paintFromPhoto(layers, painted, drawable, (id, layer, state) => {
        colors.set(id, { layer, state });
        schedule();
      });
    }
  }

  function step() {
    frame = 0;
    if (!drawable() || interacting) return;
    const limit = performance.now() + FRAME_BUDGET_MS;
    do {
      if (!work && dirty) {
        dirty = false;
        work = refine();
      }
      if (work) {
        if (work.next().done) work = undefined;
        continue;
      }
      const color = colors.entries().next();
      if (color.done) break;
      const [id, { layer, state }] = color.value;
      colors.delete(id);
      map.setFeatureState({ source: OVERTURE_SOURCE, sourceLayer: layer, id }, state);
    } while (performance.now() < limit);
    schedule();
  }

  function stopFrame() {
    cancelAnimationFrame(frame);
    frame = 0;
    work = undefined;
  }

  function pauseForScroll() {
    if (disposed) return;
    cancelAnimationFrame(frame);
    frame = 0;
    window.clearTimeout(inputRest);
    inputRest = window.setTimeout(() => {
      inputRest = 0;
      schedule();
    }, INPUT_REST_MS);
  }

  function onMoveStart(event: MapMovementEvent) {
    if (!event.originalEvent) return;
    interacting = true;
    stopFrame();
  }

  function onMoveEnd() {
    if (interacting) pauseForScroll();
    interacting = false;
    refresh();
  }

  const onTile = (event: MapSourceDataEvent) => {
    if (event.sourceId === OVERTURE_SOURCE && event.tile?.state === "loaded") refresh();
  };
  map.on("sourcedata", onTile);
  map.on("movestart", onMoveStart);
  map.on("moveend", onMoveEnd);
  void loadHeights(code).then((found) => {
    if (!found || disposed) return;
    heights = found;
    refresh();
  });

  return {
    refresh,
    pauseForScroll,
    dispose() {
      if (disposed) return;
      disposed = true;
      stopFrame();
      window.clearTimeout(inputRest);
      colors.clear();
      map.off("sourcedata", onTile);
      map.off("movestart", onMoveStart);
      map.off("moveend", onMoveEnd);
    },
  };
}
