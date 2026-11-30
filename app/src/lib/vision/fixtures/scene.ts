// Synthetic benchmark scenes for the vision pipeline. Everything here is pure
// TypeScript: a seeded scene DSL, an RGBA renderer, and an OCR simulator that
// reproduces the mistakes PP-OCRv6 makes on a photographed laptop screen.
// No native module, no JPEG, no network: the same scene renders the same bytes.

export type RGB = [number, number, number];
export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };
export type ImageBuffer = { width: number; height: number; data: Uint8Array };

export type TextRole = "chrome" | "url" | "tab" | "key" | "brand" | "tick" | "category" | "title" | "axis" | "label";

export type SceneLayer =
  | { kind: "surface"; rect: Rect; tone: number; bezel?: number; bezelTone?: number }
  | { kind: "chrome"; rect: Rect; tabs?: number | string[]; url?: string; keyboard?: boolean | string[] }
  | {
      kind: "chart";
      plot: Rect;
      xs: string[];
      ys: number[];
      yRange: [number, number];
      yTicks?: number[];
      seriesColor?: RGB;
      markerColor?: RGB;
      markers?: boolean;
      grid?: "none" | "solid" | "dashed";
      title?: string;
      card?: Rect;
      cardTone?: number;
      tickSize?: number;
      titleSize?: number;
      categorySize?: number;
      bar?: boolean;
      inkColor?: RGB;
      gridColor?: RGB;
      textColor?: RGB;
    }
  | { kind: "text"; text: string; at: Point; size?: number; color?: RGB; role?: TextRole; rotate?: number }
  | { kind: "line"; from: Point; to: Point; color?: RGB; width?: number; dash?: [number, number] }
  | { kind: "curve"; points: Point[]; color?: RGB; width?: number; markers?: boolean; markerColor?: RGB }
  | { kind: "rect"; rect: Rect; color?: RGB; width?: number; fill?: boolean }
  | { kind: "moire"; amp: number; period: number }
  | { kind: "glare"; at: Point; radius: number; strength?: number }
  | { kind: "blur"; radius: number }
  | { kind: "skew"; k: number };

export type Scene = { id?: string; width: number; height: number; background?: RGB; layers: SceneLayer[] };

export type OcrDetection = { text: string; confidence: number; quad: [Point, Point, Point, Point] };

// A 5x7 bitmap font: enough to draw tab titles, a URL, ticks, and keyboard keys.
// Each string is one row, '1' is ink. Lowercase has descenders folded into the
// seven rows on purpose; the renderer only needs crisp, recognisable glyphs.
const FONT: Record<string, readonly string[]> = {
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "10001", "11001", "10101", "10011", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  a: ["00000", "00000", "01110", "00001", "01111", "10001", "01111"],
  b: ["10000", "10000", "10110", "11001", "10001", "10001", "11110"],
  c: ["00000", "00000", "01110", "10001", "10000", "10001", "01110"],
  d: ["00001", "00001", "01101", "10011", "10001", "10001", "01111"],
  e: ["00000", "00000", "01110", "10001", "11111", "10000", "01110"],
  f: ["00110", "01001", "01000", "11100", "01000", "01000", "01000"],
  g: ["00000", "01111", "10001", "10001", "01111", "00001", "01110"],
  h: ["10000", "10000", "10110", "11001", "10001", "10001", "10001"],
  i: ["00100", "00000", "01100", "00100", "00100", "00100", "01110"],
  j: ["00010", "00000", "00110", "00010", "00010", "10010", "01100"],
  k: ["10000", "10000", "10010", "10100", "11000", "10100", "10010"],
  l: ["01100", "00100", "00100", "00100", "00100", "00100", "01110"],
  m: ["00000", "00000", "11010", "10101", "10101", "10001", "10001"],
  n: ["00000", "00000", "10110", "11001", "10001", "10001", "10001"],
  o: ["00000", "00000", "01110", "10001", "10001", "10001", "01110"],
  p: ["00000", "00000", "11110", "10001", "11110", "10000", "10000"],
  q: ["00000", "00000", "01101", "10011", "01111", "00001", "00001"],
  r: ["00000", "00000", "10110", "11001", "10000", "10000", "10000"],
  s: ["00000", "00000", "01111", "10000", "01110", "00001", "11110"],
  t: ["01000", "01000", "11100", "01000", "01000", "01001", "00110"],
  u: ["00000", "00000", "10001", "10001", "10001", "10011", "01101"],
  v: ["00000", "00000", "10001", "10001", "10001", "01010", "00100"],
  w: ["00000", "00000", "10001", "10001", "10101", "10101", "01010"],
  x: ["00000", "00000", "10001", "01010", "00100", "01010", "10001"],
  y: ["00000", "00000", "10001", "10001", "01111", "00001", "01110"],
  z: ["00000", "00000", "11111", "00010", "00100", "01000", "11111"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  ".": ["00000", "00000", "00000", "00000", "00000", "00110", "00110"],
  ",": ["00000", "00000", "00000", "00000", "00110", "00100", "01000"],
  "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
  ":": ["00000", "00110", "00110", "00000", "00110", "00110", "00000"],
  "=": ["00000", "00000", "11111", "00000", "11111", "00000", "00000"],
  "#": ["01010", "01010", "11111", "01010", "11111", "01010", "01010"],
  "@": ["01110", "10001", "10111", "10101", "10111", "10000", "01110"],
  "$": ["00100", "01111", "10100", "01110", "00101", "11110", "00100"],
  "%": ["11001", "11010", "00010", "00100", "01000", "01011", "10011"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  "_": ["00000", "00000", "00000", "00000", "00000", "00000", "11111"],
  "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
  ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
  "[": ["01110", "01000", "01000", "01000", "01000", "01000", "01110"],
  "]": ["01110", "00010", "00010", "00010", "00010", "00010", "01110"],
  "'": ["00100", "00100", "01000", "00000", "00000", "00000", "00000"],
  "\"": ["01010", "01010", "00000", "00000", "00000", "00000", "00000"],
  "?": ["01110", "10001", "00001", "00010", "00100", "00000", "00100"],
  "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
  "*": ["00000", "10101", "01110", "11111", "01110", "10101", "00000"],
  "<": ["00010", "00100", "01000", "10000", "01000", "00100", "00010"],
  ">": ["01000", "00100", "00010", "00001", "00010", "00100", "01000"],
  "|": ["00100", "00100", "00100", "00100", "00100", "00100", "00100"],
  "&": ["01100", "10010", "10100", "01000", "10101", "10010", "01101"],
};

export const FONT_HEIGHT = 7;
export const FONT_WIDTH = 5;
const FONT_ADVANCE = 6;

export function textScale(size: number): number {
  return Math.max(1, Math.round(size / FONT_HEIGHT));
}

export function textBox(text: string, at: Point, size = 14): Rect & { scale: number } {
  const scale = textScale(size);
  const chars = Array.from(text).length;
  const w = chars ? (chars * FONT_ADVANCE - 1) * scale : scale;
  return { x: at.x, y: at.y, w, h: FONT_HEIGHT * scale, scale };
}

function createImage(width: number, height: number, background: RGB): ImageBuffer {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = background[0];
    data[i * 4 + 1] = background[1];
    data[i * 4 + 2] = background[2];
    data[i * 4 + 3] = 255;
  }
  return { width, height, data };
}

function setPixel(img: ImageBuffer, x: number, y: number, color: RGB) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const px = Math.round(x);
  const py = Math.round(y);
  if (px < 0 || py < 0 || px >= img.width || py >= img.height) return;
  const i = (py * img.width + px) * 4;
  img.data[i] = color[0];
  img.data[i + 1] = color[1];
  img.data[i + 2] = color[2];
  img.data[i + 3] = 255;
}

function fillRect(img: ImageBuffer, rect: Rect, color: RGB) {
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(img.width, Math.ceil(rect.x + rect.w));
  const y1 = Math.min(img.height, Math.ceil(rect.y + rect.h));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * img.width + x) * 4;
      img.data[i] = color[0];
      img.data[i + 1] = color[1];
      img.data[i + 2] = color[2];
      img.data[i + 3] = 255;
    }
  }
}

function strokeRect(img: ImageBuffer, rect: Rect, color: RGB, width = 2) {
  fillRect(img, { x: rect.x, y: rect.y, w: rect.w, h: width }, color);
  fillRect(img, { x: rect.x, y: rect.y + rect.h - width, w: rect.w, h: width }, color);
  fillRect(img, { x: rect.x, y: rect.y, w: width, h: rect.h }, color);
  fillRect(img, { x: rect.x + rect.w - width, y: rect.y, w: width, h: rect.h }, color);
}

function dot(img: ImageBuffer, x: number, y: number, radius: number, color: RGB) {
  const rx = Math.max(0.5, radius);
  const x0 = Math.floor(x - rx);
  const x1 = Math.ceil(x + rx);
  const y0 = Math.floor(y - rx);
  const y1 = Math.ceil(y + rx);
  for (let py = y0; py <= y1; py++)
    for (let px = x0; px <= x1; px++)
      if ((px - x) ** 2 + (py - y) ** 2 <= rx * rx) setPixel(img, px, py, color);
}

function drawLine(img: ImageBuffer, a: Point, b: Point, color: RGB, width = 2) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 2));
  const radius = Math.max(0.5, width / 2);
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    dot(img, a.x + dx * t, a.y + dy * t, radius, color);
  }
}

function drawDashedLine(img: ImageBuffer, a: Point, b: Point, color: RGB, width = 1, pattern: [number, number] = [7, 5]) {
  const total = Math.hypot(b.x - a.x, b.y - a.y);
  if (total < 1) return;
  const [on, off] = pattern;
  for (let at = 0; at < total; at += on + off) {
    const from = at / total;
    const to = Math.min(1, (at + on) / total);
    drawLine(img, { x: a.x + (b.x - a.x) * from, y: a.y + (b.y - a.y) * from }, { x: a.x + (b.x - a.x) * to, y: a.y + (b.y - a.y) * to }, color, width);
  }
}

function drawGlyph(img: ImageBuffer, ch: string, x: number, y: number, scale: number, color: RGB) {
  const rows = FONT[ch] ?? FONT[ch.toUpperCase()] ?? FONT["?"]!;
  for (let gy = 0; gy < FONT_HEIGHT; gy++) {
    const row = rows[gy]!;
    for (let gx = 0; gx < FONT_WIDTH; gx++) {
      if (row[gx] !== "1") continue;
      fillRect(img, { x: x + gx * scale, y: y + gy * scale, w: scale, h: scale }, color);
    }
  }
}

function drawText(img: ImageBuffer, text: string, at: Point, size: number, color: RGB, rotate = 0) {
  const scale = textScale(size);
  const box = textBox(text, at, size);
  if (!rotate) {
    let x = at.x;
    for (const ch of Array.from(text)) {
      if (ch !== " ") drawGlyph(img, ch, x, at.y, scale, color);
      x += FONT_ADVANCE * scale;
    }
    return;
  }
  const cos = Math.cos(rotate);
  const sin = Math.sin(rotate);
  const cx = box.w / 2;
  const cy = box.h / 2;
  let cursor = 0;
  for (const ch of Array.from(text)) {
    const rows = FONT[ch] ?? FONT[ch.toUpperCase()] ?? FONT["?"]!;
    for (let gy = 0; gy < FONT_HEIGHT; gy++) {
      const row = rows[gy]!;
      for (let gx = 0; gx < FONT_WIDTH; gx++) {
        if (row[gx] !== "1") continue;
        const baseX = cursor + gx * scale - cx;
        const baseY = gy * scale - cy;
        const px = at.x + cx + baseX * cos - baseY * sin;
        const py = at.y + cy + baseX * sin + baseY * cos;
        fillRect(img, { x: Math.round(px), y: Math.round(py), w: scale, h: scale }, color);
      }
    }
    cursor += FONT_ADVANCE * scale;
  }
}

function fitText(text: string, maxWidth: number, size: number): string {
  const scale = textScale(size);
  const perChar = FONT_ADVANCE * scale;
  const room = Math.max(1, Math.floor((maxWidth + scale) / perChar));
  return Array.from(text).slice(0, room).join("");
}

type SceneToken = { text: string; box: Rect; size: number; role: TextRole; color: RGB; rotate?: number };

const DEFAULT_KEYS = ["Esc", "@", "#", "$", "%", "6", "7", "8", "Prt Sc", "Backspace", "Insert"];
const DEFAULT_TABS = ["Kotak Masuk", "Home / X", "GDGoC ITB 2026", "Handbook STACK", "Line Graphs and Cur"];

type ChromeLayout = { tabs: { name: string; chip: Rect; token: SceneToken }[]; url?: { bar: Rect; token: SceneToken }; keys: { name: string; cap: Rect; token: SceneToken }[] };

function chromeLayout(layer: Extract<SceneLayer, { kind: "chrome" }>): ChromeLayout {
  const rect = layer.rect;
  const tabNames = Array.isArray(layer.tabs) ? layer.tabs : layer.tabs ? DEFAULT_TABS.slice(0, layer.tabs) : [];
  const tabH = Math.max(16, Math.round(rect.h * 0.45));
  const gap = 4;
  const tabW = tabNames.length ? Math.max(24, Math.floor((rect.w - gap * (tabNames.length - 1)) / tabNames.length)) : 0;
  const tabs = tabNames.map((name, i) => {
    const chip = { x: rect.x + i * (tabW + gap), y: rect.y, w: tabW, h: tabH };
    const label = fitText(name, tabW - 8, 10);
    const box = textBox(label, { x: chip.x + 4, y: chip.y + Math.round((tabH - textBox(label, chip, 10).h) / 2) }, 10);
    return { name, chip, token: { text: label, box, size: 10, role: "tab" as const, color: [42, 45, 54] as RGB } };
  });
  const urlBar: Rect = { x: rect.x, y: rect.y + tabH + gap, w: rect.w, h: Math.max(18, rect.h - tabH - gap) };
  let url: ChromeLayout["url"];
  if (layer.url) {
    const label = fitText(layer.url, urlBar.w - 16, 12);
    const box = textBox(label, { x: urlBar.x + 8, y: urlBar.y + Math.round((urlBar.h - textBox(label, urlBar, 12).h) / 2) }, 12);
    url = { bar: urlBar, token: { text: label, box, size: 12, role: "url", color: [45, 48, 57] } };
  }
  const keyNames = layer.keyboard === true ? DEFAULT_KEYS : Array.isArray(layer.keyboard) ? layer.keyboard : [];
  const keyW = keyNames.length ? Math.min(84, Math.floor((rect.w - gap * (keyNames.length + 1)) / keyNames.length)) : 0;
  const keyH = Math.min(36, Math.max(18, rect.h - 12));
  const startX = rect.x + Math.max(0, Math.floor((rect.w - keyNames.length * (keyW + gap)) / 2));
  const keyY = rect.y + Math.round((rect.h - keyH) / 2);
  const keys = keyNames.map((name, i) => {
    const cap = { x: startX + i * (keyW + gap), y: keyY, w: keyW, h: keyH };
    const label = fitText(name, keyW - 6, 8);
    const box = textBox(label, { x: cap.x + Math.round((cap.w - textBox(label, cap, 8).w) / 2), y: cap.y + Math.round((cap.h - textBox(label, cap, 8).h) / 2) }, 8);
    return { name, cap, token: { text: label, box, size: 8, role: "key" as const, color: [36, 39, 48] as RGB } };
  });
  return { tabs, url, keys };
}

type ChartLayout = {
  plot: Rect;
  yTicks: number[];
  points: { x: number; y: number; value: number; index: number }[];
  title?: SceneToken;
  yLabels: SceneToken[];
  xLabels: SceneToken[];
};

function chartLayout(layer: Extract<SceneLayer, { kind: "chart" }>): ChartLayout {
  const plot = layer.plot;
  const [min, max] = layer.yRange;
  const span = max - min || 1;
  const n = Math.max(1, layer.xs.length);
  const yTicks = (layer.yTicks ?? Array.from({ length: 5 }, (_, i) => min + ((max - min) * i) / 4)).slice().sort((a, b) => a - b);
  const yOf = (value: number) => plot.y + plot.h * (1 - (value - min) / span);
  const xOf = (i: number) => (n < 2 ? plot.x + plot.w / 2 : plot.x + (plot.w * i) / (n - 1));
  const textColor = layer.textColor ?? [45, 48, 57];
  const tickSize = layer.tickSize ?? 14;
  const yLabels = yTicks.map((value) => {
    const label = String(+value.toFixed(2)).replace(".", ",");
    const at = textBox(label, { x: 0, y: 0 }, tickSize);
    return { text: label, box: { x: plot.x - 10 - at.w, y: yOf(value) - at.h / 2, w: at.w, h: at.h }, size: tickSize, role: "tick" as const, color: textColor };
  });
  const categorySize = layer.categorySize ?? tickSize;
  const xLabels = layer.xs.map((label, i) => {
    const at = textBox(label, { x: 0, y: 0 }, categorySize);
    return { text: label, box: { x: xOf(i) - at.w / 2, y: plot.y + plot.h + 8, w: at.w, h: at.h }, size: categorySize, role: "category" as const, color: textColor };
  });
  let title: SceneToken | undefined;
  if (layer.title) {
    const size = layer.titleSize ?? 18;
    const at = textBox(layer.title, { x: 0, y: 0 }, size);
    const baseY = layer.card ? layer.card.y + 6 : plot.y - at.h - 14;
    title = { text: layer.title, box: { x: plot.x + plot.w / 2 - at.w / 2, y: baseY, w: at.w, h: at.h }, size, role: "title", color: textColor };
  }
  return { plot, yTicks, points: layer.ys.map((value, i) => ({ x: xOf(i), y: yOf(value), value, index: i })), title, yLabels, xLabels };
}

function drawChart(img: ImageBuffer, layer: Extract<SceneLayer, { kind: "chart" }>) {
  const layout = chartLayout(layer);
  const ink = layer.inkColor ?? [42, 45, 55];
  const gridColor = layer.gridColor ?? [183, 188, 198];
  if (layer.card) fillRect(img, layer.card, toneColor(layer.cardTone ?? 252));
  const { plot } = layout;
  if (layer.grid && layer.grid !== "none") {
    for (const value of layout.yTicks) {
      const y = plot.y + plot.h * (1 - (value - layer.yRange[0]) / ((layer.yRange[1] - layer.yRange[0]) || 1));
      if (layer.grid === "dashed") drawDashedLine(img, { x: plot.x, y }, { x: plot.x + plot.w, y }, gridColor, 1);
      else drawLine(img, { x: plot.x, y }, { x: plot.x + plot.w, y }, gridColor, 1);
    }
  }
  drawLine(img, { x: plot.x, y: plot.y }, { x: plot.x, y: plot.y + plot.h }, ink, 2);
  drawLine(img, { x: plot.x, y: plot.y + plot.h }, { x: plot.x + plot.w, y: plot.y + plot.h }, ink, 2);
  for (const value of layout.yTicks) {
    const y = plot.y + plot.h * (1 - (value - layer.yRange[0]) / ((layer.yRange[1] - layer.yRange[0]) || 1));
    drawLine(img, { x: plot.x - 5, y }, { x: plot.x, y }, ink, 2);
  }
  for (const point of layout.points) drawLine(img, { x: point.x, y: plot.y + plot.h }, { x: point.x, y: plot.y + plot.h + 5 }, ink, 2);
  const series = layer.seriesColor ?? [126, 58, 190];
  if (layer.bar) {
    const barW = Math.max(6, Math.floor(plot.w / (layout.points.length * 2.2)));
    for (const point of layout.points) fillRect(img, { x: point.x - barW / 2, y: point.y, w: barW, h: plot.y + plot.h - point.y }, series);
  } else {
    for (let i = 1; i < layout.points.length; i++) {
      const a = layout.points[i - 1]!;
      const b = layout.points[i]!;
      drawLine(img, a, b, series, 3);
    }
    if (layer.markers) {
      const marker = layer.markerColor ?? [36, 96, 220];
      for (const point of layout.points) dot(img, point.x, point.y, 4.5, marker);
    }
  }
  if (layout.title) drawText(img, layout.title.text, layout.title.box, layout.title.size, layout.title.color);
  for (const token of [...layout.yLabels, ...layout.xLabels]) drawText(img, token.text, token.box, token.size, token.color);
}

function drawChrome(img: ImageBuffer, layer: Extract<SceneLayer, { kind: "chrome" }>) {
  const layout = chromeLayout(layer);
  for (const [i, tab] of layout.tabs.entries()) {
    fillRect(img, tab.chip, toneColor(i === 0 ? 250 : 211));
    strokeRect(img, tab.chip, toneColor(160), 1);
    drawText(img, tab.token.text, tab.token.box, tab.token.size, tab.token.color);
  }
  if (layout.url) {
    fillRect(img, layout.url.bar, toneColor(224));
    strokeRect(img, layout.url.bar, toneColor(165), 1);
    drawText(img, layout.url.token.text, layout.url.token.box, layout.url.token.size, layout.url.token.color);
  }
  for (const key of layout.keys) {
    fillRect(img, key.cap, toneColor(202));
    strokeRect(img, key.cap, toneColor(96), 1);
    drawText(img, key.token.text, key.token.box, key.token.size, key.token.color);
  }
}

function toneColor(tone: number): RGB {
  const t = Math.max(0, Math.min(255, Math.round(tone)));
  return [t, t, t];
}

function drawCurve(img: ImageBuffer, layer: Extract<SceneLayer, { kind: "curve" }>) {
  const color = layer.color ?? [126, 58, 190];
  for (let i = 1; i < layer.points.length; i++) drawLine(img, layer.points[i - 1]!, layer.points[i]!, color, layer.width ?? 3);
  if (layer.markers) for (const p of layer.points) dot(img, p.x, p.y, 4, layer.markerColor ?? [36, 96, 220]);
}

function applyMoire(img: ImageBuffer, amp: number, period: number) {
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const d = amp * Math.sin((x * 1.7 + y) / Math.max(1, period));
      const i = (y * img.width + x) * 4;
      img.data[i] = Math.max(0, Math.min(255, img.data[i]! + d));
      img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1]! + d));
      img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2]! + d));
    }
  }
}

function applyGlare(img: ImageBuffer, at: Point, radius: number, strength: number) {
  const r = Math.max(1, radius);
  for (let y = Math.max(0, Math.floor(at.y - r)); y < Math.min(img.height, Math.ceil(at.y + r)); y++) {
    for (let x = Math.max(0, Math.floor(at.x - r)); x < Math.min(img.width, Math.ceil(at.x + r)); x++) {
      const d = Math.hypot(x - at.x, y - at.y) / r;
      if (d >= 1) continue;
      const k = strength * (1 - d);
      const i = (y * img.width + x) * 4;
      img.data[i] = Math.min(255, img.data[i]! + 255 * k);
      img.data[i + 1] = Math.min(255, img.data[i + 1]! + 255 * k);
      img.data[i + 2] = Math.min(255, img.data[i + 2]! + 255 * k);
    }
  }
}

function applyBlur(img: ImageBuffer, radius: number) {
  const r = Math.max(1, Math.round(radius));
  const src = img.data.slice();
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const sums = [0, 0, 0];
      let count = 0;
      for (let dy = -r; dy <= r; dy++) {
        const py = y + dy;
        if (py < 0 || py >= img.height) continue;
        for (let dx = -r; dx <= r; dx++) {
          const px = x + dx;
          if (px < 0 || px >= img.width) continue;
          const i = (py * img.width + px) * 4;
          sums[0]! += src[i]!;
          sums[1]! += src[i + 1]!;
          sums[2]! += src[i + 2]!;
          count++;
        }
      }
      const i = (y * img.width + x) * 4;
      img.data[i] = Math.round(sums[0]! / count);
      img.data[i + 1] = Math.round(sums[1]! / count);
      img.data[i + 2] = Math.round(sums[2]! / count);
    }
  }
}

function applySkew(img: ImageBuffer, k: number) {
  const src = img.data.slice();
  for (let y = 0; y < img.height; y++) {
    const shift = k * (y - img.height / 2);
    for (let x = 0; x < img.width; x++) {
      const sx = Math.max(0, Math.min(img.width - 1, Math.round(x - shift)));
      const from = (y * img.width + sx) * 4;
      const to = (y * img.width + x) * 4;
      img.data[to] = src[from]!;
      img.data[to + 1] = src[from + 1]!;
      img.data[to + 2] = src[from + 2]!;
      img.data[to + 3] = 255;
    }
  }
}

export function renderScene(scene: Scene): ImageBuffer {
  const img = createImage(scene.width, scene.height, scene.background ?? [245, 245, 243]);
  for (const layer of scene.layers) {
    switch (layer.kind) {
      case "surface": {
        if (layer.bezel && layer.bezel > 0) {
          fillRect(img, { x: layer.rect.x - layer.bezel, y: layer.rect.y - layer.bezel, w: layer.rect.w + layer.bezel * 2, h: layer.rect.h + layer.bezel * 2 }, toneColor(layer.bezelTone ?? 18));
        }
        fillRect(img, layer.rect, toneColor(layer.tone));
        break;
      }
      case "chrome":
        drawChrome(img, layer);
        break;
      case "chart":
        drawChart(img, layer);
        break;
      case "text":
        drawText(img, layer.text, layer.at, layer.size ?? 14, layer.color ?? [38, 41, 50], layer.rotate ?? 0);
        break;
      case "line":
        if (layer.dash) drawDashedLine(img, layer.from, layer.to, layer.color ?? [42, 45, 55], layer.width ?? 2, layer.dash);
        else drawLine(img, layer.from, layer.to, layer.color ?? [42, 45, 55], layer.width ?? 2);
        break;
      case "curve":
        drawCurve(img, layer);
        break;
      case "rect":
        if (layer.fill) fillRect(img, layer.rect, layer.color ?? [238, 238, 232]);
        strokeRect(img, layer.rect, layer.color ?? [42, 45, 55], layer.width ?? 2);
        break;
      case "moire":
        applyMoire(img, layer.amp, layer.period);
        break;
      case "glare":
        applyGlare(img, layer.at, layer.radius, layer.strength ?? 0.25);
        break;
      case "blur":
        applyBlur(img, layer.radius);
        break;
      case "skew":
        applySkew(img, layer.k);
        break;
    }
  }
  return img;
}

export function sceneTokens(scene: Scene): SceneToken[] {
  const tokens: SceneToken[] = [];
  for (const layer of scene.layers) {
    if (layer.kind === "text") {
      tokens.push({ text: layer.text, box: textBox(layer.text, layer.at, layer.size ?? 14), size: layer.size ?? 14, role: layer.role ?? "label", color: layer.color ?? [38, 41, 50], rotate: layer.rotate });
    } else if (layer.kind === "chrome") {
      const layout = chromeLayout(layer);
      for (const tab of layout.tabs) tokens.push(tab.token);
      if (layout.url) tokens.push(layout.url.token);
      for (const key of layout.keys) tokens.push(key.token);
    } else if (layer.kind === "chart") {
      const layout = chartLayout(layer);
      if (layout.title) tokens.push(layout.title);
      tokens.push(...layout.yLabels, ...layout.xLabels);
    }
  }
  return tokens;
}

// LCG with the same recurrence as the existing test helper, so seeds are stable.
export class Rng {
  private state: number;
  constructor(seed: number) {
    this.state = (seed >>> 0) || 1;
  }
  next(): number {
    this.state = (this.state * 1103515245 + 12345) & 0x7fffffff;
    return this.state / 0x80000000;
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  int(n: number): number {
    return Math.min(n - 1, Math.floor(this.next() * n));
  }
  pick<T>(items: readonly T[]): T {
    return items[Math.min(items.length - 1, this.int(items.length))]!;
  }
}

const DIGIT_CONFUSIONS: Record<string, string[]> = {
  "0": ["6", "8", "9"],
  "1": ["7", "4"],
  "2": ["7", "3"],
  "3": ["8", "2", "5"],
  "4": ["9", "1", "7"],
  "5": ["6", "3", "8"],
  "6": ["0", "5", "8"],
  "7": ["1", "2", "4"],
  "8": ["3", "0", "6", "9"],
  "9": ["4", "0", "8"],
};

const TAB_MISREADS: Record<string, string> = {
  "Handbook STACK": "Handbool ST",
  "Line Graphs and Cur": "Line Graphs and Cvr",
};

const KEY_MISREADS: Record<string, string> = {
  "Prt Sc": "Prt Scr",
  Esc: "Ese",
  Backspace: "Backspaee",
};

function confuseDigit(text: string, rng: Rng): string {
  const chars = Array.from(text);
  const digits = chars.map((ch, i) => (ch >= "0" && ch <= "9" ? i : -1)).filter((i) => i >= 0);
  if (!digits.length || !rng.chance(0.22)) return text;
  const at = rng.pick(digits);
  const original = chars[at]!;
  chars[at] = rng.pick(DIGIT_CONFUSIONS[original] ?? [original]);
  return chars.join("");
}

function dropChance(role: TextRole): number {
  switch (role) {
    case "key":
      return 0.24;
    case "tab":
      return 0.08;
    case "url":
      return 0.02;
    case "brand":
      return 0.05;
    case "tick":
      return 0.08;
    case "category":
      return 0.05;
    case "title":
      return 0.03;
    case "axis":
      return 0.05;
    default:
      return 0.06;
  }
}

function corruptText(text: string, role: TextRole, rng: Rng): string {
  if (role === "url") {
    // The real PP-OCRv6 read of this URL was "GDGoncampunitb.comy/hackathon = 9,1".
    return text.replace("campus", "campuni").replace(".com/", ".comy/") + " = 9,1";
  }
  if (role === "tab" && rng.chance(0.5)) return TAB_MISREADS[text] ?? text;
  if (role === "key" && rng.chance(0.35)) return KEY_MISREADS[text] ?? text;
  if (role === "tick") return confuseDigit(text, rng);
  return text;
}

function boxToQuad(box: Rect, angle: number): [Point, Point, Point, Point] {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const corner = (x: number, y: number): Point => ({
    x: Math.round((cx + (x - cx) * cos - (y - cy) * sin) * 10) / 10,
    y: Math.round((cy + (x - cx) * sin + (y - cy) * cos) * 10) / 10,
  });
  return [corner(box.x, box.y), corner(box.x + box.w, box.y), corner(box.x + box.w, box.y + box.h), corner(box.x, box.y + box.h)];
}

function hashSeed(seed: number, index: number): number {
  return ((seed * 2654435761) ^ (index * 40503)) >>> 0;
}

type InternalDetection = OcrDetection & { box: Rect; role: TextRole; order: number };

// Simulates PP-OCRv6 on the scene's own text: word boxes with jitter, dropped
// tokens, digit confusions, a corrupted URL row, merged keyboard keys, and the
// floating "CO"/"GD" fragments that come from a photographed logo.
export function ocrFromScene(scene: Scene, seed: number): OcrDetection[] {
  const tokens = sceneTokens(scene);
  const hasUrl = tokens.some((t) => t.role === "url");
  const detections: InternalDetection[] = [];
  tokens.forEach((token, index) => {
    const rng = new Rng(hashSeed(seed, index));
    const cx = token.box.x + token.box.w / 2;
    const cy = token.box.y + token.box.h / 2;
    if (cx < 0 || cy < 0 || cx >= scene.width || cy >= scene.height) return;
    if (rng.chance(dropChance(token.role))) return;
    const text = corruptText(token.text, token.role, rng);
    const jitterX = rng.chance(0.5) ? 1 : -1;
    const jitterY = rng.chance(0.5) ? 1 : -1;
    const box = { x: token.box.x + jitterX, y: token.box.y + jitterY, w: Math.max(4, token.box.w + rng.int(3)), h: Math.max(4, token.box.h + rng.int(3)) };
    detections.push({
      text,
      confidence: Math.round((0.58 + rng.next() * 0.4) * 100) / 100,
      quad: boxToQuad(box, token.rotate ?? 0),
      box,
      role: token.role,
      order: index,
    });
  });

  // Adjacent keyboard keys / tabs are often returned as one box.
  const merged: InternalDetection[] = [];
  for (const det of detections.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)) {
    const prev = merged.at(-1);
    const mergeable = prev && (prev.role === "key" || prev.role === "tab") && prev.role === det.role;
    const sameRow = prev ? Math.abs(prev.box.y + prev.box.h / 2 - (det.box.y + det.box.h / 2)) <= Math.max(prev.box.h, det.box.h) * 0.5 : false;
    const close = prev ? det.box.x - (prev.box.x + prev.box.w) <= 14 : false;
    if (prev && mergeable && sameRow && close && new Rng(hashSeed(seed + 7, det.order)).chance(0.16)) {
      const x = Math.min(prev.box.x, det.box.x);
      const y = Math.min(prev.box.y, det.box.y);
      const w = Math.max(prev.box.x + prev.box.w, det.box.x + det.box.w) - x;
      const h = Math.max(prev.box.y + prev.box.h, det.box.y + det.box.h) - y;
      merged[merged.length - 1] = { ...prev, text: `${prev.text} ${det.text}`, box: { x, y, w, h }, quad: boxToQuad({ x, y, w, h }, 0), confidence: Math.min(prev.confidence, det.confidence) };
    } else {
      merged.push(det);
    }
  }

  // Logo and browser-chrome fragments that the real read added around the URL.
  if (hasUrl) {
    const urlToken = tokens.find((t) => t.role === "url")!;
    const fake: { text: string; box: Rect; confidence: number }[] = [
      { text: "CO", box: { x: urlToken.box.x - 8, y: Math.max(4, urlToken.box.y - 26), w: 16, h: 14 }, confidence: 0.74 },
      { text: "GD", box: { x: urlToken.box.x + 28, y: Math.max(4, urlToken.box.y - 26), w: 16, h: 14 }, confidence: 0.71 },
      { text: "9,1", box: { x: urlToken.box.x + 190, y: urlToken.box.y + 6, w: 22, h: 12 }, confidence: 0.66 },
    ];
    for (const token of fake) {
      const cx = token.box.x + token.box.w / 2;
      const cy = token.box.y + token.box.h / 2;
      if (cx < 0 || cy < 0 || cx >= scene.width || cy >= scene.height) continue;
      merged.push({ text: token.text, confidence: token.confidence, quad: boxToQuad(token.box, 0), box: token.box, role: "chrome", order: merged.length });
    }
  }

  return merged
    .sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
    .map(({ text, confidence, quad }) => ({ text, confidence, quad }));
}

export function detectionsToBoxes(detections: OcrDetection[], scale = 1): { text: string; confidence: number; rect: Rect }[] {
  return detections.map((d) => {
    const xs = d.quad.map((p) => p.x * scale);
    const ys = d.quad.map((p) => p.y * scale);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return { text: d.text, confidence: d.confidence, rect: { x: left, y: top, w: Math.max(...xs) - left, h: Math.max(...ys) - top } };
  });
}

export type LegKind = "naik" | "turun" | "datar";
export type TruthPoint = { label: string; value: number; x: number; y: number };

export type FixtureTruth = {
  id: string;
  mode: "chart" | "bar" | "paper" | "geometry" | "formula" | "dark" | "clipped";
  chromeTokens: string[];
  extraChromeTokens?: string[];
  xLabels?: string[];
  yTicks?: number[];
  series?: TruthPoint[];
  legs?: LegKind[];
  expectParabola?: boolean;
  uncertain?: boolean;
  surface?: Rect;
};

export type SceneFixture = { id: string; scene: Scene; seed: number; truth: FixtureTruth };

function normPoint(scene: Scene, x: number, y: number): Point {
  return { x: Math.round((x / scene.width) * 1000), y: Math.round((y / scene.height) * 1000) };
}

function chartTruth(scene: Scene, layer: Extract<SceneLayer, { kind: "chart" }>): TruthPoint[] {
  const [min, max] = layer.yRange;
  const span = max - min || 1;
  const n = layer.xs.length;
  return layer.ys.map((value, i) => {
    const px = n < 2 ? layer.plot.x + layer.plot.w / 2 : layer.plot.x + (layer.plot.w * i) / (n - 1);
    const py = layer.plot.y + layer.plot.h * (1 - (value - min) / span);
    const norm = normPoint(scene, px, py);
    return { label: layer.xs[i] ?? String(i + 1), value, x: norm.x, y: norm.y };
  });
}

function chromeVocabulary(scene: Scene): string[] {
  const out: string[] = [];
  for (const layer of scene.layers) {
    if (layer.kind === "chrome") {
      const layout = chromeLayout(layer);
      out.push(...layout.tabs.map((t) => t.name));
      if (layout.url && layer.url) out.push(layer.url);
      out.push(...layout.keys.map((k) => k.name));
    }
    if (layer.kind === "text" && (layer.role === "chrome" || layer.role === "brand" || layer.role === "tab" || layer.role === "key" || layer.role === "url")) out.push(layer.text);
  }
  return [...new Set(out)];
}

function makeFixture(
  id: string,
  scene: Scene,
  seed: number,
  truth: Omit<FixtureTruth, "id" | "chromeTokens"> & { chromeTokens?: string[] },
): SceneFixture {
  const chromeTokens = [...new Set([...chromeVocabulary(scene), ...(truth.extraChromeTokens ?? []), ...(truth.chromeTokens ?? [])])];
  return { id, scene: { ...scene, id }, seed, truth: { ...truth, id, chromeTokens } };
}

// The real photo: an ADVAN laptop screen with Chrome tabs, a URL row, a
// keyboard, and a light chart card. Aspect ratio follows the 1599x899 original.
const LAPTOP_XS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const LAPTOP_YS = [10, 20, 15, 25, 50, 50, 30];
const LAPTOP_Y = [10, 50] as [number, number];
const laptopChart: Extract<SceneLayer, { kind: "chart" }> = {
  kind: "chart",
  plot: { x: 270, y: 150, w: 450, h: 200 },
  xs: LAPTOP_XS,
  ys: LAPTOP_YS,
  yRange: LAPTOP_Y,
  yTicks: [10, 20, 30, 40, 50],
  seriesColor: [126, 58, 190],
  markerColor: [36, 96, 220],
  markers: true,
  grid: "dashed",
  title: "Ice Creams Sold",
  card: { x: 190, y: 112, w: 600, h: 292 },
  tickSize: 14,
  titleSize: 18,
};

const laptopScene: Scene = {
  width: 960,
  height: 540,
  background: [18, 20, 24],
  layers: [
    { kind: "surface", rect: { x: 54, y: 14, w: 852, h: 398 }, tone: 237, bezel: 12, bezelTone: 16 },
    { kind: "chrome", rect: { x: 70, y: 26, w: 820, h: 64 }, tabs: ["Kotak Masuk", "Home / X", "GDGoC ITB 2026", "Handbook STACK", "Line Graphs and Cur"], url: "GDGoncampusitb.com/hackathon" },
    laptopChart,
    { kind: "chrome", rect: { x: 70, y: 420, w: 820, h: 90 }, keyboard: ["Esc", "@", "#", "$", "%", "6", "7", "8", "Prt Sc", "Backspace", "Insert"] },
    { kind: "text", text: "ADVAN", at: { x: 448, y: 514 }, size: 14, color: [148, 148, 152], role: "brand" },
    { kind: "moire", amp: 2.5, period: 66 },
  ],
};

const paperScene: Scene = {
  width: 960,
  height: 540,
  background: [226, 222, 210],
  layers: [
    { kind: "surface", rect: { x: 70, y: 26, w: 820, h: 488 }, tone: 240, bezel: 3, bezelTone: 190 },
    { kind: "line", from: { x: 190, y: 430 }, to: { x: 810, y: 430 }, color: [46, 46, 50], width: 3 },
    { kind: "line", from: { x: 190, y: 430 }, to: { x: 190, y: 74 }, color: [46, 46, 50], width: 3 },
    { kind: "text", text: "x", at: { x: 790, y: 440 }, size: 18, role: "axis" },
    { kind: "text", text: "y", at: { x: 168, y: 86 }, size: 18, role: "axis" },
    { kind: "text", text: "Parabola", at: { x: 430, y: 60 }, size: 18, role: "title" },
    {
      kind: "curve",
      points: Array.from({ length: 61 }, (_, i) => {
        const x = 230 + i * (500 / 60);
        const t = (x - 480) / 250;
        return { x, y: 400 - 280 * (1 - t * t) };
      }),
      color: [44, 44, 50],
      width: 3,
    },
  ],
};

const cubeFront = [{ x: 280, y: 210 }, { x: 540, y: 190 }, { x: 560, y: 400 }, { x: 300, y: 420 }];
const cubeBack = cubeFront.map((p) => ({ x: p.x + 70, y: p.y - 60 }));
const whiteboardScene: Scene = {
  width: 960,
  height: 540,
  background: [30, 34, 38],
  layers: [
    { kind: "surface", rect: { x: 24, y: 18, w: 912, h: 504 }, tone: 236, bezel: 8, bezelTone: 100 },
    ...cubeFront.map((p, i) => ({ kind: "line" as const, from: p, to: cubeBack[i]!, color: [44, 46, 52] as RGB, width: 3 })),
    ...cubeFront.map((p, i) => ({ kind: "line" as const, from: p, to: cubeFront[(i + 1) % cubeFront.length]!, color: [44, 46, 52] as RGB, width: 3 })),
    ...cubeBack.map((p, i) => ({ kind: "line" as const, from: p, to: cubeBack[(i + 1) % cubeBack.length]!, color: [44, 46, 52] as RGB, width: 3 })),
    { kind: "text", text: "A", at: { x: 266, y: 202 }, size: 16, role: "label" },
    { kind: "text", text: "B", at: { x: 548, y: 182 }, size: 16, role: "label" },
    { kind: "text", text: "C", at: { x: 622, y: 126 }, size: 16, role: "label" },
    { kind: "text", text: "D", at: { x: 636, y: 336 }, size: 16, role: "label" },
    { kind: "text", text: "6 cm", at: { x: 382, y: 438 }, size: 16, role: "label" },
  ],
};

const formulaScene: Scene = {
  width: 960,
  height: 540,
  background: [34, 36, 40],
  layers: [
    { kind: "surface", rect: { x: 40, y: 27, w: 880, h: 486 }, tone: 231, bezel: 1, bezelTone: 120 },
    { kind: "text", text: "y = 2x + 3", at: { x: 250, y: 150 }, size: 36, role: "label" },
    { kind: "text", text: "v = s/t", at: { x: 300, y: 280 }, size: 36, role: "label" },
    { kind: "text", text: "Rumus gerak", at: { x: 330, y: 80 }, size: 24, role: "title" },
  ],
};

const barChart: Extract<SceneLayer, { kind: "chart" }> = {
  kind: "chart",
  plot: { x: 280, y: 160, w: 430, h: 240 },
  xs: ["A", "B", "C", "D", "E"],
  ys: [12, 18, 9, 22, 15],
  yRange: [0, 25],
  yTicks: [0, 5, 10, 15, 20, 25],
  seriesColor: [40, 120, 190],
  grid: "dashed",
  title: "Nilai per Kategori",
  card: { x: 200, y: 120, w: 590, h: 330 },
  tickSize: 14,
  titleSize: 18,
  bar: true,
};

const barScene: Scene = {
  width: 960,
  height: 540,
  background: [230, 230, 226],
  layers: [
    { kind: "surface", rect: { x: 50, y: 25, w: 860, h: 490 }, tone: 244, bezel: 2, bezelTone: 180 },
    barChart,
  ],
};

const clippedChart: Extract<SceneLayer, { kind: "chart" }> = {
  kind: "chart",
  plot: { x: 220, y: 170, w: 740, h: 210 },
  xs: LAPTOP_XS,
  ys: LAPTOP_YS,
  yRange: LAPTOP_Y,
  yTicks: [10, 20, 30, 40, 50],
  seriesColor: [126, 58, 190],
  markerColor: [36, 96, 220],
  markers: true,
  grid: "dashed",
  title: "Ice Creams Sold",
  card: { x: 180, y: 132, w: 780, h: 292 },
  tickSize: 14,
  titleSize: 18,
};

const clippedScene: Scene = {
  width: 960,
  height: 540,
  background: [235, 235, 231],
  layers: [
    { kind: "surface", rect: { x: 40, y: 24, w: 880, h: 492 }, tone: 247, bezel: 2, bezelTone: 185 },
    clippedChart,
  ],
};

const darkChart: Extract<SceneLayer, { kind: "chart" }> = {
  kind: "chart",
  plot: { x: 280, y: 160, w: 430, h: 240 },
  xs: ["Mon", "Tue", "Wed", "Thu", "Fri"],
  ys: [4, 12, 8, 20, 16],
  yRange: [0, 20],
  yTicks: [0, 5, 10, 15, 20],
  seriesColor: [90, 220, 255],
  markerColor: [255, 180, 70],
  markers: true,
  grid: "dashed",
  title: "Suhu",
  card: { x: 200, y: 120, w: 590, h: 330 },
  cardTone: 24,
  inkColor: [218, 222, 230],
  gridColor: [78, 86, 100],
  textColor: [220, 224, 232],
  tickSize: 14,
  titleSize: 18,
};

const darkScene: Scene = {
  width: 960,
  height: 540,
  background: [9, 11, 15],
  layers: [
    { kind: "surface", rect: { x: 30, y: 20, w: 900, h: 500 }, tone: 28, bezel: 2, bezelTone: 8 },
    darkChart,
  ],
};

export const LAPTOP_LINE_CHART: SceneFixture = makeFixture("laptop-line-chart", laptopScene, 11, {
  mode: "chart",
  chromeTokens: ["ADVAN", "CO", "GD"],
  extraChromeTokens: ["9,1"],
  xLabels: LAPTOP_XS,
  yTicks: [10, 20, 30, 40, 50],
  series: chartTruth(laptopScene, laptopChart),
  legs: ["naik", "turun", "naik", "naik", "datar", "turun"],
  expectParabola: false,
  surface: { x: 54, y: 14, w: 852, h: 398 },
});

export const PAPER_PARABOLA: SceneFixture = makeFixture("paper-parabola", paperScene, 3, {
  mode: "paper",
  chromeTokens: [],
  expectParabola: true,
  surface: { x: 70, y: 26, w: 820, h: 488 },
});

export const WHITEBOARD_3D: SceneFixture = makeFixture("whiteboard-3d", whiteboardScene, 5, {
  mode: "geometry",
  chromeTokens: [],
  surface: { x: 24, y: 18, w: 912, h: 504 },
});

export const FORMULA_NOTES: SceneFixture = makeFixture("formula-notes", formulaScene, 4, {
  mode: "formula",
  chromeTokens: [],
  surface: { x: 40, y: 27, w: 880, h: 486 },
});

export const BAR_CHART: SceneFixture = makeFixture("bar-chart", barScene, 9, {
  mode: "bar",
  chromeTokens: [],
  xLabels: barChart.xs,
  yTicks: barChart.yTicks,
  series: chartTruth(barScene, barChart),
  surface: { x: 50, y: 25, w: 860, h: 490 },
});

export const CLIPPED_RIGHT: SceneFixture = makeFixture("clipped-right", clippedScene, 13, {
  mode: "clipped",
  chromeTokens: [],
  xLabels: LAPTOP_XS.slice(0, 6),
  yTicks: [10, 20, 30, 40, 50],
  series: chartTruth(clippedScene, clippedChart).slice(0, 6),
  legs: ["naik", "turun", "naik", "naik", "datar"],
  uncertain: true,
  surface: { x: 40, y: 24, w: 880, h: 492 },
});

export const DARK_SCREEN: SceneFixture = makeFixture("dark-screen", darkScene, 17, {
  mode: "dark",
  chromeTokens: [],
  xLabels: darkChart.xs,
  yTicks: darkChart.yTicks,
  series: chartTruth(darkScene, darkChart),
  legs: ["naik", "turun", "naik", "turun"],
  surface: { x: 30, y: 20, w: 900, h: 500 },
});

export const FIXTURES: readonly SceneFixture[] = [LAPTOP_LINE_CHART, PAPER_PARABOLA, WHITEBOARD_3D, FORMULA_NOTES, BAR_CHART, CLIPPED_RIGHT, DARK_SCREEN];

export function fixtureById(id: string): SceneFixture | undefined {
  return FIXTURES.find((f) => f.id === id);
}
