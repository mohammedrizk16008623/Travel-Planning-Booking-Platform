// The butterfly mark painted on the runway (FoldScene.tsx lays it flat in
// front of where the plane stops). The logo (public/art/home/runway-mark.webp,
// white with the shape in its alpha) is worn here like old runway paint:
// thinned unevenly over the whole mark, flecked where it has chipped, and
// rubbed off in long streaks where tyres run along the runway (the image's
// up-down).

const SRC = "/art/home/runway-mark.webp";

// Repeatable pseudo-random numbers, so the wear looks the same on every visit
function hash(x: number, y: number) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

// Smooth noise, 0..1, with features about `size` px across
export function noise(x: number, y: number, size: number) {
  const fx = x / size;
  const fy = y / size;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const a = hash(x0, y0);
  const b = hash(x0 + 1, y0);
  const c = hash(x0, y0 + 1);
  const d = hash(x0 + 1, y0 + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function wear(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return canvas;
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = pixels.data;
  const W = canvas.width;
  // Tyre tracks: a few bands down the runway, each wavering a little
  const tracks = [0.3, 0.36, 0.62, 0.7].map((u, i) => ({ x: u * W, width: W * (0.018 + 0.012 * hash(i, 7)) }));
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4 + 3;
      if (!data[i]) continue;
      // Thinned unevenly: broad patches, then finer grain
      let keep = 0.55 + 0.45 * noise(x, y, 140);
      keep *= 0.75 + 0.25 * noise(x + 999, y, 22);
      // Chips: small flecks where the paint is gone
      if (noise(x + 31, y + 77, 5) > 0.83) keep *= 0.25;
      // Rubbed off along the tyre tracks, more in some stretches than others
      for (const track of tracks) {
        const off = Math.abs(x - track.x - 6 * Math.sin(y / 90)) / track.width;
        if (off < 1) keep *= 1 - 0.7 * (1 - off * off) * (0.4 + 0.6 * noise(track.x, y, 60));
      }
      // Streaky in the direction the tyres run
      keep *= 0.82 + 0.18 * noise(x, y * 0.08, 3);
      data[i] = Math.round(data[i] * keep);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

let painted: Promise<HTMLCanvasElement | null> | null = null;

/** The worn mark as a canvas (null if the image can't be loaded), made once */
export function paintRunwayMark() {
  painted ??= new Promise((resolve) => {
    if (typeof document === "undefined") return resolve(null);
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(wear(image));
    image.onerror = () => resolve(null);
    image.src = SRC;
  });
  return painted;
}
