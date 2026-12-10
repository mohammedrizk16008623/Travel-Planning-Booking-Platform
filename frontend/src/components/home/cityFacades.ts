import type { ExpressionSpecification, Map as CityMap } from "maplibre-gl";

// One atlas tile spans four window bays and two storeys. Larger variants at
// closer zooms keep bays at street scale as MapLibre overzooms vector tiles.
const levels = [15, 16, 17, 18];
const glass: ExpressionSpecification = ["match", ["coalesce", ["get", "class"], ""], ["office", "commercial", "hotel"], true, false];
const utility: ExpressionSpecification = ["match", ["coalesce", ["get", "class"], ""], ["roof", "shed", "garage", "garages", "greenhouse", "warehouse", "hangar"], true, false];
const pattern = (z: number): ExpressionSpecification => ["case", utility, "wall-plain", glass, `wall-glass-${z}`, `wall-stone-${z}`];
export const facadePattern: ExpressionSpecification = ["step", ["zoom"], pattern(15), 16, pattern(16), 17, pattern(17), 18, pattern(18)];

export function addFacades(map: CityMap) {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#d8c9b7";
  g.fillRect(0, 0, 128, 64);
  map.addImage("wall-plain", g.getImageData(0, 0, 2, 2));
  for (const kind of ["stone", "glass"]) {
    const modern = kind === "glass";
    g.fillStyle = modern ? "#bec8c7" : "#e4d5c1";
    g.fillRect(0, 0, 128, 64);
    for (let row = 0; row < 2; row++) {
      const y = row * 32;
      g.fillStyle = modern ? "#8d9c9a" : "#baa997";
      g.fillRect(0, y + 28, 128, 2);
      for (let bay = 0; bay < 4; bay++) {
        const x = bay * 32 + (modern ? 2 : 6);
        const w = modern ? 28 : 18;
        g.fillStyle = "#66767b";
        g.fillRect(x, y + 5, w, 18);
        g.fillStyle = ["#a3b7ba", "#b8c6c3", "#93a8af", "#c7bdac"][(bay + row * 2) % 4];
        g.fillRect(x + 2, y + 8, w - 4, 13);
        g.fillStyle = "#e9dfcf";
        g.fillRect(x + w / 2, y + 6, 1, 16);
        g.fillRect(x - 1, y + 23, w + 2, 2);
      }
    }
    const image = g.getImageData(0, 0, 128, 64);
    for (const z of levels) map.addImage(`wall-${kind}-${z}`, image, { pixelRatio: 2 ** (19 - z) });
  }
}
