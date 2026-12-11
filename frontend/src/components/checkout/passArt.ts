// What is printed: the boarding pass and everything the kiosk's screen shows,
// each drawn on a 2D canvas, so the paper in the scene, the screen and the page
// that goes to the printer all come from the same drawing.
import type { CabinId } from "@/components/scene/cabinShape";

export type PassData = {
  name: string;
  fromCode: string;
  fromCity: string;
  toCode: string;
  toCity: string;
  cabin: CabinId;
  seat: string;
  flight: string;
  date: string;
  boards: string;
  gate: string;
  ref: string;
  /** The line under the barcode; the home page's demo pass says it is not valid */
  footer?: string;
};

export const CABIN_NAME: Record<CabinId, string> = {
  first: "First",
  business: "Business",
  premium_economy: "Premium economy",
  economy: "Economy",
};

const CREAM = "#F8EEE1";
const PAPER = "#FBF3E6";
const NAVY = "#232A4D";
const SOFT = "#5A5F86";
const MAGENTA = "#E2287E";
const DEEP = "#B8155F";
const LAVENDER = "#CDC7DF";

/** Reads the page's own fonts, whose names next/font makes up */
export function pageFonts() {
  const probe = (cls: string) => {
    const el = document.createElement("span");
    el.className = cls;
    el.style.display = "none";
    document.body.appendChild(el);
    const family = getComputedStyle(el).fontFamily;
    el.remove();
    return family;
  };
  return { display: probe("font-display"), mono: probe("font-mono") };
}
export type Fonts = ReturnType<typeof pageFonts>;

export function hashOf(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function roundedPath(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}

function fit(c: CanvasRenderingContext2D, text: string, font: (px: number) => string, px: number, width: number) {
  let size = px;
  c.font = font(size);
  while (size > 10 && c.measureText(text).width > width) {
    size -= 2;
    c.font = font(size);
  }
  return size;
}

function planeMark(c: CanvasRenderingContext2D, x: number, y: number, s: number, fill: string) {
  c.save();
  c.translate(x, y);
  c.rotate(Math.PI / 2);
  c.scale(s / 24, s / 24);
  c.translate(-12, -12);
  c.fillStyle = fill;
  c.fill(new Path2D("M12 1.5l1.5 7.6L21.5 14v2.2l-8-2.1-.5 5 2.6 1.9v1.5L12 21.4l-3.6 1.1V21l2.6-1.9-.5-5-8 2.1V14l8-4.9z"));
  c.restore();
}

export const PASS_PX = { w: 816, h: 1496 };
// Where the tear line runs, as a share of the height from the top
export const TEAR = 0.735;

/** The boarding pass, top at the top. Outside its outline stays transparent, so
 * the corners and the notches at the tear line are real cuts in the paper */
export function drawPass(canvas: HTMLCanvasElement, d: PassData, f: Fonts) {
  const { w, h } = PASS_PX;
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext("2d")!;
  c.clearRect(0, 0, w, h);
  const m = 8;
  const tear = Math.round(h * TEAR);
  const notch = 26;
  const r = 34;

  // The sheet
  const sheet = new Path2D();
  sheet.moveTo(m + r, m);
  sheet.lineTo(w - m - r, m);
  sheet.arcTo(w - m, m, w - m, m + r, r);
  sheet.lineTo(w - m, tear - notch);
  sheet.arc(w - m, tear, notch, -Math.PI / 2, Math.PI / 2, true);
  sheet.lineTo(w - m, h - m - r);
  sheet.arcTo(w - m, h - m, w - m - r, h - m, r);
  sheet.lineTo(m + r, h - m);
  sheet.arcTo(m, h - m, m, h - m - r, r);
  sheet.lineTo(m, tear + notch);
  sheet.arc(m, tear, notch, Math.PI / 2, -Math.PI / 2, true);
  sheet.lineTo(m, m + r);
  sheet.arcTo(m, m, m + r, m, r);
  sheet.closePath();
  c.fillStyle = PAPER;
  c.fill(sheet);

  c.save();
  c.clip(sheet);

  // The header band, ending on the site's slant
  c.fillStyle = MAGENTA;
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(w, 0);
  c.lineTo(w, 190);
  c.lineTo(0, 236);
  c.closePath();
  c.fill();
  c.fillStyle = DEEP;
  c.beginPath();
  c.moveTo(0, 236);
  c.lineTo(w, 190);
  c.lineTo(w, 200);
  c.lineTo(0, 246);
  c.closePath();
  c.fill();
  // Racing stripes down the right edge, as on the plane
  c.fillStyle = MAGENTA;
  for (const [x, wide] of [
    [w - 58, 22],
    [w - 24, 10],
  ]) {
    c.beginPath();
    c.moveTo(x + 26, 190);
    c.lineTo(x + 26 + wide, 190);
    c.lineTo(x + wide - 18, tear - 40);
    c.lineTo(x - 18, tear - 40);
    c.closePath();
    c.fill();
  }

  // Faint pen hatching in the lower corner, the look of the site's clouds
  c.strokeStyle = LAVENDER;
  c.lineWidth = 2;
  c.globalAlpha = 0.55;
  for (let i = 0; i < 26; i++) {
    const a = 40 + i * 13;
    c.beginPath();
    c.moveTo(a, tear - 24);
    c.lineTo(a + 34, tear - 58 - (i % 3) * 8);
    c.stroke();
  }
  c.globalAlpha = 1;
  c.restore();

  const left = 60;
  const right = w - 96;
  const display = (px: number, weight = 800, italic = true) => `${italic ? "italic " : ""}${weight} ${px}px ${f.display}`;
  const mono = (px: number, weight = 500) => `${weight} ${px}px ${f.mono}`;
  c.textBaseline = "alphabetic";

  c.fillStyle = CREAM;
  c.font = display(72);
  c.fillText("contrail", left - 4, 112);
  c.font = mono(25, 600);
  c.fillText("BOARDING PASS", left, 158);
  planeMark(c, w - 96, 88, 76, CREAM);

  // The route
  c.fillStyle = NAVY;
  const route = 322;
  const codeFont = (px: number) => display(px);
  const codeSize = Math.min(fit(c, d.fromCode, codeFont, 148, 270), fit(c, d.toCode, codeFont, 148, 270));
  c.font = codeFont(codeSize);
  c.fillText(d.fromCode, left - 4, route + 62);
  c.textAlign = "right";
  c.fillText(d.toCode, right + 4, route + 62);
  c.textAlign = "left";
  // the line between them, with the little plane on it
  const y = route + 112;
  c.strokeStyle = NAVY;
  c.lineWidth = 4;
  c.setLineDash([2, 12]);
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(left, y);
  c.lineTo(right, y);
  c.stroke();
  c.setLineDash([]);
  c.lineCap = "butt";
  c.fillStyle = PAPER;
  c.fillRect((left + right) / 2 - 42, y - 30, 84, 60);
  planeMark(c, (left + right) / 2, y, 58, MAGENTA);
  c.fillStyle = SOFT;
  c.font = mono(25);
  c.fillText(clip(c, d.fromCity, 270), left, y + 52);
  c.textAlign = "right";
  c.fillText(clip(c, d.toCity, 270), right, y + 52);
  c.textAlign = "left";

  const label = (t: string, x: number, yy: number) => {
    c.fillStyle = SOFT;
    c.font = mono(21, 600);
    c.fillText(t.toUpperCase(), x, yy);
  };
  const value = (t: string, x: number, yy: number, px = 44, width = 300) => {
    c.fillStyle = NAVY;
    const font = (s: number) => display(s, 700);
    fit(c, t, font, px, width);
    c.fillText(t, x, yy);
  };

  let row = 560;
  label("Passenger", left, row);
  value(d.name, left, row + 54, 54, right - left);
  row += 124;
  c.strokeStyle = LAVENDER;
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(left, row - 34);
  c.lineTo(right, row - 34);
  c.stroke();
  const mid = left + (right - left) * 0.52;
  label("Flight", left, row);
  value(d.flight, left, row + 50);
  label("Date", mid, row);
  value(d.date, mid, row + 50, 44, right - mid);
  row += 118;
  label("Boards", left, row);
  value(d.boards, left, row + 50);
  label("Gate", mid, row);
  value(d.gate, mid, row + 50, 44, right - mid);
  row += 118;
  label("Class", left, row);
  value(CABIN_NAME[d.cabin], left, row + 50, 44, mid - left - 16);
  // The seat, the one thing you look for at the gate
  c.fillStyle = NAVY;
  roundedPath(c, mid, row - 26, 168, 104, 10);
  c.fill();
  c.fillStyle = CREAM;
  c.font = mono(18, 600);
  c.fillText("SEAT", mid + 14, row - 4);
  c.font = display(58);
  c.fillText(d.seat, mid + 14, row + 58);

  // The tear line
  c.strokeStyle = SOFT;
  c.lineWidth = 3;
  c.setLineDash([12, 12]);
  c.beginPath();
  c.moveTo(m + notch + 12, tear);
  c.lineTo(w - m - notch - 12, tear);
  c.stroke();
  c.setLineDash([]);

  // The stub: who, where to, and the code
  const stub = tear + 64;
  c.fillStyle = NAVY;
  c.font = display(46);
  c.fillText(`${d.fromCode} – ${d.toCode}`, left, stub + 8);
  c.textAlign = "right";
  c.font = display(46);
  c.fillStyle = MAGENTA;
  c.fillText(d.seat, w - left, stub + 8);
  c.textAlign = "left";
  label(clip(c, d.name, 420), left, stub + 46);
  c.textAlign = "right";
  label(d.flight, w - left, stub + 46);
  c.textAlign = "left";

  // Bars made from the booking, so every pass has its own
  let seed = hashOf(`${d.ref}${d.name}${d.seat}${d.fromCode}${d.toCode}`);
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  c.fillStyle = NAVY;
  const barTop = stub + 76;
  const barH = h - barTop - 92;
  for (let x = left; x < w - left - 8; ) {
    const bar = 3 + Math.floor(next() * 4) * 3;
    c.fillRect(x, barTop, Math.min(bar, w - left - x), barH);
    x += bar + 4 + Math.floor(next() * 3) * 3;
  }
  c.fillStyle = SOFT;
  c.font = mono(22, 500);
  c.textAlign = "center";
  c.fillText(`${d.ref}  ·  ${d.footer ?? "DEMO, NOT VALID FOR TRAVEL"}`, w / 2, h - 54);
  c.textAlign = "left";

  // The cut edge, inked like everything else on the site
  c.strokeStyle = NAVY;
  c.lineWidth = 6;
  c.stroke(sheet);
}

function clip(c: CanvasRenderingContext2D, text: string, width: number) {
  if (c.measureText(text).width <= width) return text;
  let t = text;
  while (t.length > 1 && c.measureText(`${t}…`).width > width) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/* ------------------------------------------------------------- the screen */

export type ScreenState = "idle" | "paying" | "paid" | "printing" | "take" | "done";
/** What the screen is laid out in; its canvas has SCREEN_SHARP times as many pixels */
export const SCREEN_PX = { w: 400, h: 320 };
export const SCREEN_SHARP = 2;
/** The two things on the screen that answer the pointer (Checkout.tsx lays real ones over them) */
export const SCREEN_FIELDS = {
  name: { x: 30, y: 152, w: 340, h: 36 },
  pay: { x: 30, y: 240, w: 340, h: 36 },
  /** Where a real card form goes over the screen, while it is open (ScreenForm.card) */
  card: { x: 30, y: 66, w: 340, h: 202 },
};
/** The check-out form as it stands, which the screen shows */
export type ScreenForm = {
  name: string;
  focus: "name" | "pay" | null;
  hover: boolean;
  total: string;
  /** A real payment (the flight booking journey): the name is already known and money does move */
  live?: boolean;
  /** How long the seats stay held, as m:ss (the flight booking journey) */
  hold?: string;
  /** The card form is open over the screen: the screen lays itself out round it */
  card?: boolean;
  /** A short message for whoever stands at it (a refused card), at the foot of the screen */
  note?: string;
};

const P_BG = "#A91B69";
const P_SKY = "#C6317F";
const P_DIM = "#E06AA6";
const P_MID = "#FFB4D3";
const P_HI = "#FFF1E6";

/** One frame of the screen */
export function drawScreen(canvas: HTMLCanvasElement, state: ScreenState, d: PassData, t: number, progress: number, f: Fonts, form: ScreenForm) {
  const { w, h } = SCREEN_PX;
  const c = canvas.getContext("2d")!;
  c.setTransform(SCREEN_SHARP, 0, 0, SCREEN_SHARP, 0, 0);
  c.fillStyle = P_BG;
  c.fillRect(0, 0, w, h);
  const mono = (px: number, weight = 700) => `${weight} ${px}px ${f.mono}`;
  const display = (px: number) => `italic 800 ${px}px ${f.display}`;
  const blink = Math.floor(t * 1.7) % 2 === 0;
  const centre = (text: string, y: number, px: number, fill = P_HI) => {
    c.font = mono(px);
    c.fillStyle = fill;
    c.textAlign = "center";
    c.fillText(text, w / 2, y);
    c.textAlign = "left";
  };
  c.textBaseline = "alphabetic";

  c.fillStyle = P_HI;
  c.font = display(25);
  c.fillText("contrail", 29, 47);

  const bar = (y: number, share: number) => {
    c.strokeStyle = P_MID;
    c.lineWidth = 2;
    c.strokeRect(50, y, w - 100, 20);
    c.fillStyle = P_HI;
    const cells = Math.floor(share * 20);
    for (let i = 0; i < cells; i++) c.fillRect(54 + i * ((w - 108) / 20), y + 4, (w - 108) / 20 - 3, 12);
  };

  if (state === "idle") {
    // The check-out itself: the trip, a name to type, and the button
    const [left, right] = [30, w - 30];
    const side = (text: string, x: number, y: number, align: CanvasTextAlign = "left") => {
      c.textAlign = align;
      c.fillText(text, x, y);
      c.textAlign = "left";
    };
    c.fillStyle = form.hold === "0:00" ? P_HI : P_MID;
    c.font = mono(12);
    side(form.hold ? `SEATS HELD ${form.hold}` : "CHECK OUT", right, 45, "right");
    c.fillStyle = P_DIM;
    c.fillRect(left, 56, right - left, 2);

    if (form.card) {
      // The card form is laid over this frame; the screen keeps the total
      // and who handles the card round it
      const box = SCREEN_FIELDS.card;
      c.strokeStyle = P_DIM;
      c.lineWidth = 2;
      c.strokeRect(box.x, box.y, box.w, box.h);
      c.fillStyle = P_MID;
      c.font = mono(11);
      side(`TOTAL ${form.total}`, left, 288);
      side("SECURED BY STRIPE", right, 288, "right");
      c.font = mono(9, 500);
      side("CARD DETAILS NEVER REACH CONTRAIL", left, 301);
      return;
    }

    c.fillStyle = P_HI;
    c.font = display(42);
    const fromEnd = left + c.measureText(d.fromCode).width + 12;
    const toStart = right - c.measureText(d.toCode).width - 12;
    side(d.fromCode, left - 2, 103);
    side(d.toCode, right + 2, 103, "right");
    c.fillStyle = P_MID;
    for (let x = fromEnd; x < toStart - 4; x += 11) c.fillRect(x, 87, 6, 2);
    c.fillStyle = P_BG;
    c.fillRect(w / 2 - 22, 72, 44, 32);
    planeMark(c, w / 2, 88, 28, P_HI);
    c.fillStyle = P_MID;
    c.font = mono(12, 500);
    side(clip(c, d.fromCity, 150), left, 122);
    side(clip(c, d.toCity, 150), right, 122, "right");

    const box = SCREEN_FIELDS.name;
    const typing = form.focus === "name";
    c.fillStyle = P_MID;
    c.font = mono(11);
    c.fillText(form.live ? "LEAD PASSENGER" : "PASSENGER NAME", left, 146);
    if (typing) {
      c.fillStyle = P_SKY;
      c.fillRect(box.x, box.y, box.w, box.h);
    }
    c.strokeStyle = typing ? P_HI : P_MID;
    c.lineWidth = typing ? 3 : 2;
    c.strokeRect(box.x, box.y, box.w, box.h);
    const typed = form.name.toUpperCase();
    const nameFont = (px: number) => mono(px);
    fit(c, typed, nameFont, 20, box.w - 36);
    const textX = box.x + 11;
    const textY = box.y + 25;
    if (typed) {
      c.fillStyle = P_HI;
      c.fillText(typed, textX, textY);
    } else if (!typing) {
      c.fillStyle = P_MID;
      c.font = mono(16, 500);
      c.fillText("TYPE YOUR NAME", textX + 16, textY - 1);
    }
    if ((blink || typing) && !form.live) {
      if (blink) {
        c.fillStyle = P_HI;
        c.fillRect(textX + (typed ? c.measureText(typed).width + 3 : 0), box.y + 9, 10, 18);
      }
    }

    const facts: [string, string, number, number][] = [
      ["CABIN", CABIN_NAME[d.cabin].toUpperCase(), left, 158],
      ["SEAT", d.seat, 206, 70],
      ["TOTAL", form.total, 290, 80],
    ];
    for (const [name, value, x, width] of facts) {
      c.fillStyle = P_MID;
      c.font = mono(11);
      c.fillText(name, x, 208);
      c.fillStyle = P_HI;
      fit(c, value, nameFont, 17, width);
      c.fillText(value, x, 228);
    }

    const go = SCREEN_FIELDS.pay;
    const ready = form.name.trim().length > 0;
    const hot = form.hover || form.focus === "pay";
    if (ready) {
      c.fillStyle = hot ? P_MID : P_HI;
      c.fillRect(go.x, go.y, go.w, go.h);
    } else {
      c.strokeStyle = hot ? P_MID : P_DIM;
      c.lineWidth = 2;
      c.strokeRect(go.x, go.y, go.w, go.h);
    }
    if (form.focus === "pay") {
      c.strokeStyle = P_HI;
      c.lineWidth = 2;
      c.strokeRect(go.x - 4, go.y - 4, go.w + 8, go.h + 8);
    }
    centre(form.live ? "PAY BY CARD" : "PAY AND PRINT", go.y + 24, 18, ready ? "#560C38" : P_MID);
    if (form.note) {
      // Up to two lines, in the brightest ink
      c.font = mono(10);
      const words = form.note.toUpperCase().split(/\s+/);
      const lines = [""];
      for (const word of words) {
        const next = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word;
        if (c.measureText(next).width <= right - left || !lines[lines.length - 1]) lines[lines.length - 1] = next;
        else if (lines.length < 2) lines.push(word);
        else {
          lines[1] = clip(c, `${lines[1]} ${word}`, right - left);
          break;
        }
      }
      lines.forEach((line, i) => centre(line, 292 + i * 13, 10, P_HI));
    } else {
      c.font = mono(10, 500);
      centre(form.live ? "CARD DETAILS ARE HANDLED BY STRIPE" : "DEMO. NO PAYMENT IS TAKEN", 293, 10, P_MID);
    }
  } else if (state === "paying") {
    centre("CONTACTING BANK", 130, 24);
    centre(form.live ? "KEEP YOUR CARD IN THE READER" : "DEMO: NO MONEY MOVES", 160, 15, P_MID);
    bar(192, progress);
  } else if (state === "paid") {
    centre("PAYMENT OK", 130, 34);
    centre("THANK YOU", 170, 20, P_MID);
    c.strokeStyle = P_HI;
    c.lineWidth = 7;
    c.beginPath();
    c.moveTo(w / 2 - 26, 212);
    c.lineTo(w / 2 - 6, 234);
    c.lineTo(w / 2 + 30, 194);
    c.stroke();
  } else if (state === "printing") {
    centre("PRINTING", 130, 34);
    centre("YOUR BOARDING PASS", 164, 18, P_MID);
    bar(198, progress);
  } else if (state === "take") {
    centre("TAKE YOUR PASS", 134, 30);
    centre("GRAB IT BELOW", 170, 18, P_MID);
    if (blink) {
      c.fillStyle = P_HI;
      c.beginPath();
      c.moveTo(w / 2 - 22, 204);
      c.lineTo(w / 2 + 22, 204);
      c.lineTo(w / 2, 238);
      c.closePath();
      c.fill();
    }
  } else {
    centre("HAVE A GOOD FLIGHT", 136, 25);
    centre(`GATE ${d.gate}  BOARDS ${d.boards}`, 172, 18, P_MID);
    centre(`BOOKING ${d.ref}`, 204, 18, P_MID);
  }
}

/** The sign's lettering */
export function drawSign(canvas: HTMLCanvasElement, f: Fonts) {
  canvas.width = 960;
  canvas.height = 176;
  const c = canvas.getContext("2d")!;
  c.clearRect(0, 0, 960, 176);
  c.fillStyle = CREAM;
  c.font = `italic 800 112px ${f.display}`;
  c.textBaseline = "middle";
  c.textAlign = "center";
  c.fillText("contrail", 420, 90);
  for (const [x, wide] of [
    [806, 28],
    [850, 14],
  ]) {
    c.beginPath();
    c.moveTo(x + 56, 8);
    c.lineTo(x + 56 + wide, 8);
    c.lineTo(x + wide, 168);
    c.lineTo(x, 168);
    c.closePath();
    c.fill();
  }
}

/** The wordmark printed on the kiosk's housing (the flight booking's
 * terminal, which has no sign on top): navy ink with the two magenta strokes */
export function drawLogo(canvas: HTMLCanvasElement, f: Fonts) {
  canvas.width = 840;
  canvas.height = 200;
  const c = canvas.getContext("2d")!;
  c.clearRect(0, 0, 840, 200);
  c.fillStyle = NAVY;
  c.font = `italic 800 120px ${f.display}`;
  c.textBaseline = "middle";
  c.textAlign = "center";
  c.fillText("contrail", 360, 100);
  c.fillStyle = MAGENTA;
  for (const [x, wide] of [
    [690, 30],
    [736, 15],
  ]) {
    c.beginPath();
    c.moveTo(x + 60, 22);
    c.lineTo(x + 60 + wide, 22);
    c.lineTo(x + wide, 178);
    c.lineTo(x, 178);
    c.closePath();
    c.fill();
  }
}

/** The contactless mark on the reader */
export function drawReader(canvas: HTMLCanvasElement) {
  canvas.width = 340;
  canvas.height = 100;
  const c = canvas.getContext("2d")!;
  c.clearRect(0, 0, 340, 100);
  c.strokeStyle = LAVENDER;
  c.lineWidth = 7;
  c.lineCap = "round";
  for (let i = 0; i < 4; i++) {
    c.beginPath();
    c.arc(110 + i * 8, 50, 14 + i * 13, -0.75, 0.75);
    c.stroke();
  }
  c.fillStyle = LAVENDER;
  c.fillRect(210, 30, 74, 40);
  c.fillStyle = "#3A3F63";
  c.fillRect(218, 40, 58, 6);
}
