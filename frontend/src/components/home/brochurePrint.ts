// The Tokyo itinerary as a printed Z-fold: four pages typeset onto canvases,
// each over its inked illustration (fold-1..4.webp), like a little travel
// newspaper. FoldScene.tsx wraps the canvases round the 3D paper and
// ItineraryReader.tsx lays them out flat to read, so both show one print.
// The words sit in the blank paper around each drawing and clear of the
// route ribbon (ROUTE_STOPS in FoldScene.tsx), which flies across the sky band.

export type Stop = { time: string; place: string; note: string };
export type Day = { kicker: string; title: string; dek: string; stops: Stop[] };
export type Page = { label: string; art: string; days: Day[] };

export const EDITION = { masthead: "The Contrail Times" };

export const PAGES: Page[] = [
  {
    label: "Day 01 · Arrival",
    art: "/art/home/fold-1.webp",
    days: [
      {
        kicker: "Day 01",
        title: "Touch down, look up",
        dek: "Land at Haneda before nine, leave the bags in Shinjuku and reach Asakusa as the lanterns come on.",
        stops: [
          { time: "08:40", place: "Arrive · HND", note: "Terminal 3, monorail into town" },
          { time: "15:00", place: "Check in · Shinjuku", note: "Two blocks from the south exit" },
          { time: "18:30", place: "Explore · Asakusa", note: "Senso-ji and Nakamise after dark" },
        ],
      },
    ],
  },
  {
    label: "Day 02 · Fuji",
    art: "/art/home/fold-2.webp",
    days: [
      {
        kicker: "Day 02",
        title: "A clear day for Fuji",
        dek: "Bullet train to Odawara, then the Hakone loop by ropeway and boat, back in the city by dark.",
        stops: [
          { time: "07:10", place: "Shinkansen · Tokyo Sta.", note: "Kodama to Odawara" },
          { time: "10:30", place: "Cruise · Lake Ashi", note: "Fuji on the left side" },
          { time: "14:00", place: "Ropeway · Owakudani", note: "Steam vents and black eggs" },
          { time: "19:40", place: "Return · Shinjuku", note: "Romancecar, window seat" },
        ],
      },
    ],
  },
  {
    label: "Days 03–04 · Coast & city",
    art: "/art/home/fold-3.webp",
    days: [
      {
        kicker: "Day 03",
        title: "Old capital by the sea",
        dek: "An hour south to Kamakura, then the little Enoden line along the coast.",
        stops: [
          { time: "09:00", place: "Great Buddha · Kamakura", note: "Before the tour groups" },
          { time: "12:30", place: "Enoden · Enoshima", note: "Lunch on the island" },
          { time: "18:30", place: "Sunset · Shonan coast", note: "Fuji over the water" },
        ],
      },
      {
        kicker: "Day 04",
        title: "Market to midnight",
        dek: "Breakfast at the fish market, an afternoon of gardens, and the crossing at night.",
        stops: [
          { time: "07:00", place: "Breakfast · Tsukiji", note: "Outer market stalls" },
          { time: "13:00", place: "Gardens · Hamarikyu", note: "Matcha by the pond" },
          { time: "20:00", place: "Crossing · Shibuya", note: "From the station deck" },
        ],
      },
    ],
  },
  {
    label: "Day 05 · Departure",
    art: "/art/home/fold-4.webp",
    days: [
      {
        kicker: "Day 05",
        title: "One last pagoda",
        dek: "A slow morning at Senso-ji's five-storey pagoda before the flight home.",
        stops: [
          { time: "08:00", place: "Pagoda · Senso-ji", note: "Quiet before the shops open" },
          { time: "11:00", place: "Check out · Shinjuku", note: "Bags sent ahead to HND" },
          { time: "15:20", place: "Depart · HND", note: "Window seat, wing view" },
        ],
      },
    ],
  },
];

/** Side of each printed page, px */
export const PRINT = 2048;

const INK = "#232A4D";
const INK_SOFT = "#3A4170";
const MAGENTA = "#E2287E";
const MAGENTA_DEEP = "#B8155F";
const PAPER = "#F8EADD";

type Fonts = { display: string; body: string; mono: string };

function fontFamilies(): Fonts {
  const style = getComputedStyle(document.body);
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    display: read("--font-poppins", "ui-sans-serif, system-ui, sans-serif"),
    body: read("--font-manrope", "ui-sans-serif, system-ui, sans-serif"),
    mono: read("--font-plex-mono", "ui-monospace, monospace"),
  };
}

function load(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${src}`));
    img.src = src;
  });
}

/** Lines of `text` that fit in `width` at the current font */
function wrap(g: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && g.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

// Fine paper fibre and a little uneven ink, multiplied over the page
function grainTile() {
  const size = 256;
  const tile = document.createElement("canvas");
  tile.width = tile.height = size;
  const g = tile.getContext("2d")!;
  const data = g.createImageData(size, size);
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < data.data.length; i += 4) {
    const v = 236 + rand() * 19;
    data.data[i] = v;
    data.data[i + 1] = v - 2;
    data.data[i + 2] = v - 5;
    data.data[i + 3] = 255;
  }
  g.putImageData(data, 0, 0);
  // Fibres
  g.globalAlpha = 0.18;
  g.strokeStyle = "#b8a990";
  g.lineWidth = 0.6;
  for (let i = 0; i < 70; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const a = rand() * Math.PI;
    const l = 4 + rand() * 14;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + rand() * 3, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  return tile;
}

/** "DAY 02" with the site's slanted magenta bar */
function kicker(g: CanvasRenderingContext2D, fonts: Fonts, text: string, x: number, y: number) {
  g.save();
  g.fillStyle = MAGENTA;
  g.beginPath();
  g.moveTo(x + 14, y);
  g.lineTo(x + 104, y);
  g.lineTo(x + 90, y + 12);
  g.lineTo(x, y + 12);
  g.closePath();
  g.fill();
  g.fillStyle = INK;
  g.font = `700 36px ${fonts.display}`;
  g.textBaseline = "middle";
  g.letterSpacing = "6px";
  g.fillText(text.toUpperCase(), x + 124, y + 6);
  g.restore();
}

type Block = { x: number; y: number; width: number };

/** Kicker, headline and standfirst; returns the y below them */
function heading(g: CanvasRenderingContext2D, fonts: Fonts, day: Day, { x, y, width }: Block, size = 104) {
  kicker(g, fonts, day.kicker, x, y);
  let at = y + 52;
  g.fillStyle = INK;
  g.textBaseline = "top";
  g.font = `800 italic ${size}px ${fonts.display}`;
  g.letterSpacing = `${-size * 0.035}px`;
  for (const line of wrap(g, day.title.toUpperCase(), width)) {
    g.fillText(line, x, at);
    at += size * 0.94;
  }
  g.letterSpacing = "0px";
  at += 22;
  g.fillStyle = INK_SOFT;
  g.font = `500 40px ${fonts.body}`;
  for (const line of wrap(g, day.dek, width)) {
    g.fillText(line, x, at);
    at += 54;
  }
  return at;
}

/** Timetable rows: time, place, note, with hairlines between */
function timetable(g: CanvasRenderingContext2D, fonts: Fonts, stops: Stop[], { x, y, width }: Block, rowHeight = 132) {
  g.save();
  g.textBaseline = "top";
  stops.forEach((s, i) => {
    const top = y + i * rowHeight;
    g.strokeStyle = INK;
    g.globalAlpha = i === 0 ? 0.9 : 0.35;
    g.lineWidth = i === 0 ? 4 : 2;
    g.beginPath();
    g.moveTo(x, top);
    g.lineTo(x + width, top);
    g.stroke();
    g.globalAlpha = 1;
    g.fillStyle = MAGENTA_DEEP;
    g.font = `400 46px ${fonts.mono}`;
    g.fillText(s.time, x, top + 22);
    g.fillStyle = INK;
    g.font = `700 italic 40px ${fonts.display}`;
    g.fillText(s.place.toUpperCase(), x + 170, top + 20, width - 170);
    g.fillStyle = INK_SOFT;
    g.font = `500 32px ${fonts.body}`;
    g.fillText(s.note, x + 170, top + 74, width - 170);
  });
  g.restore();
  return y + stops.length * rowHeight;
}

// The page layouts, in print px (2048 square)
function layout(g: CanvasRenderingContext2D, fonts: Fonts, index: number) {
  const page = PAGES[index];
  if (index === 0) {
    // Masthead, the first day and its timetable in the open sky right of the
    // tower, above the temple
    const x = 780;
    const width = 1170;
    g.fillStyle = INK;
    g.textBaseline = "top";
    g.font = `800 italic 112px ${fonts.display}`;
    g.letterSpacing = "-4px";
    const mast = EDITION.masthead.toUpperCase();
    const fit = Math.min(1, width / g.measureText(mast).width);
    g.font = `800 italic ${Math.floor(112 * fit)}px ${fonts.display}`;
    g.fillText(mast, x, 96);
    g.letterSpacing = "0px";
    g.fillRect(x, 96 + 112 * fit + 18, width, 6);
    g.fillRect(x, 96 + 112 * fit + 32, width, 2);
    const below = heading(g, fonts, page.days[0], { x, y: 290, width }, 86);
    timetable(g, fonts, page.days[0].stops, { x, y: below + 26, width }, 112);
  } else if (index === 1) {
    // Above Fuji, and the timetable along the foot
    heading(g, fonts, page.days[0], { x: 130, y: 70, width: 1780 });
    const [a, b, c, d] = page.days[0].stops;
    timetable(g, fonts, [a, b], { x: 130, y: 1640, width: 840 }, 150);
    timetable(g, fonts, [c, d], { x: 1080, y: 1640, width: 840 }, 150);
  } else if (index === 2) {
    // Two days side by side between the clouds and the waves
    const columns = [
      { x: 120, width: 850 },
      { x: 1080, width: 850 },
    ];
    page.days.forEach((day, i) => {
      const below = heading(g, fonts, day, { ...columns[i], y: 930 }, 76);
      timetable(g, fonts, day.stops, { ...columns[i], y: below + 18 }, 118);
    });
    g.fillStyle = INK;
    g.globalAlpha = 0.3;
    g.fillRect(1024, 940, 2, 760);
    g.globalAlpha = 1;
  } else {
    // Left of the pagoda: the last day, then a coupon to book it
    const block = { x: 110, width: 720 };
    heading(g, fonts, page.days[0], { ...block, y: 90 }, 92);
    const end = timetable(g, fonts, page.days[0].stops, { ...block, y: 990 }, 140);
    const top = end + 60;
    g.save();
    g.strokeStyle = INK;
    g.lineWidth = 4;
    g.setLineDash([18, 12]);
    g.strokeRect(block.x, top, block.width, 330);
    g.setLineDash([]);
    g.fillStyle = MAGENTA;
    g.fillRect(block.x + 30, top + 40, 130, 14);
    g.fillStyle = INK;
    g.textBaseline = "top";
    g.font = `800 italic 64px ${fonts.display}`;
    g.fillText("BOOK THIS TRIP", block.x + 30, top + 78, block.width - 60);
    g.fillStyle = INK_SOFT;
    g.font = `500 34px ${fonts.body}`;
    g.fillText("Flights, four nights and every stop", block.x + 30, top + 170, block.width - 60);
    g.fillText("above, planned in one place.", block.x + 30, top + 214, block.width - 60);
    // Scissors on the dashed line
    g.font = `400 44px ${fonts.mono}`;
    g.fillStyle = INK;
    g.fillText("✂", block.x + block.width - 70, top - 26);
    g.restore();
  }
}

async function printAll(size: number) {
  const fonts = fontFamilies();
  await Promise.all(
    [`800 italic 100px ${fonts.display}`, `700 italic 40px ${fonts.display}`, `700 36px ${fonts.display}`, `500 40px ${fonts.body}`, `400 40px ${fonts.mono}`].map((f) =>
      document.fonts.load(f).catch(() => []),
    ),
  );
  const arts = await Promise.all(PAGES.map((p) => load(p.art)));
  const grain = grainTile();
  const scale = size / PRINT;
  return arts.map((art, i) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const g = canvas.getContext("2d")!;
    g.scale(scale, scale);
    g.fillStyle = PAPER;
    g.fillRect(0, 0, PRINT, PRINT);
    g.imageSmoothingQuality = "high";
    g.drawImage(art, 0, 0, PRINT, PRINT);
    layout(g, fonts, i);
    // Paper under the ink and the drawing
    g.globalCompositeOperation = "multiply";
    g.fillStyle = g.createPattern(grain, "repeat")!;
    g.fillRect(0, 0, PRINT, PRINT);
    g.globalCompositeOperation = "source-over";
    return canvas;
  });
}

const printed = new Map<number, Promise<HTMLCanvasElement[]>>();
/** The four printed pages at `size` px (default 1024 to match the 1024px source art and save 4x VRAM) */
export function printBrochure(size = 1024) {
  let promise = printed.get(size);
  if (!promise) {
    promise = printAll(size).catch((error) => {
      printed.delete(size);
      throw error;
    });
    printed.set(size, promise);
  }
  return promise;
}
