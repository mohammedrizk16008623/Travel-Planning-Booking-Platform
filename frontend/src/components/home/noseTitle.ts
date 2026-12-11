// "Tokyo, day by day" painted on the airliner's nose, under the cockpit
// windows (FoldScene.tsx wraps it onto the fuselage): TOKYO big on top, DAY
// BY DAY smaller under it, both in the site's display face, slanted, navy
// with the magenta block shadow the site's buttons have, and a little uneven
// like brushed paint.
import { noise } from "./runwayMark";

const NAVY = "#232A4D";
const MAGENTA = "#E2287E";
// Wide, because FoldScene.tsx wraps it round the nose (the sides squeeze)
const W = 2048;
const H = 600;

// The family the page's display headings use (next/font gives it a made-up name)
function displayFamily() {
  const probe = document.createElement("span");
  probe.className = "font-display";
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  document.body.append(probe);
  const family = getComputedStyle(probe).fontFamily;
  probe.remove();
  return family || "sans-serif";
}

// One line of lettering: magenta block shadow, then navy, sized to `width`
function letter(ctx: CanvasRenderingContext2D, text: string, family: string, y: number, width: number, maxSize: number, spacing: number) {
  let size = maxSize;
  const fit = () => {
    ctx.font = `italic 800 ${size}px ${family}`;
    ctx.letterSpacing = `${spacing * size}px`;
    return ctx.measureText(text).width;
  };
  const measured = fit();
  if (measured > width) {
    size *= width / measured;
    fit();
  }
  const x = W / 2;
  const drop = size * 0.075;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  // The shadow, outlined in navy like the rest of the plane's ink
  ctx.fillStyle = MAGENTA;
  ctx.strokeStyle = NAVY;
  ctx.lineWidth = size * 0.045;
  ctx.strokeText(text, x + drop, y + drop);
  ctx.fillText(text, x + drop, y + drop);
  ctx.fillStyle = NAVY;
  ctx.fillText(text, x, y);
  return size;
}

function paint(family: string) {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return canvas;
  letter(ctx, "TOKYO", family, H * 0.64, W * 0.9, H * 0.66, -0.03);
  letter(ctx, "DAY BY DAY", family, H * 0.93, W * 0.5, H * 0.22, 0.06);
  // Brushed on: the paint a little thinner here and there
  const pixels = ctx.getImageData(0, 0, W, H);
  const data = pixels.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4 + 3;
      if (!data[i]) continue;
      const keep = (0.86 + 0.14 * noise(x, y, 70)) * (0.93 + 0.07 * noise(x + 500, y * 0.15, 4));
      data[i] = Math.round(data[i] * keep);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

let painted: Promise<HTMLCanvasElement | null> | null = null;

/** The lettering as a canvas, once the display face has loaded (null on the server) */
export function paintNoseTitle() {
  painted ??= (async () => {
    if (typeof document === "undefined") return null;
    const family = displayFamily();
    try {
      await document.fonts.load(`italic 800 100px ${family}`, "TOKYO DAY BY");
    } catch {
      // Paint in whatever face there is
    }
    return paint(family);
  })();
  return painted;
}
