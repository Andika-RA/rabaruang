// Reads one photo into a Board, entirely on the phone, and times every step so
// testers can see where the seconds go.

import { Directory, File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat, type ImageManipulatorContext, type ImageRef, type ImageResult } from "expo-image-manipulator";
import jpeg from "jpeg-js";
import type { OcrDetection } from "react-native-executorch";
import type { ImageBuffer } from "react-native-executorch/cv";
import type { Board, Point } from "./board";
import { findInk, toGray, type Gray, type Ink } from "./vision/ink";
import { buildBoard, fixScales, looksLikeText, NUMBER, splitNumbers, SURE, unreadMarks, withCloserLook, type Mark, type Text } from "./vision/scene";

// The OCR model reads small handwriting better from a larger image; the ink pass
// only needs a small one.
const OCR_SIDE = 1280;
const INK_SIDE = 800;

export type Recognize = (input: ImageBuffer) => Promise<OcrDetection[]>;

export type Reading = {
  board: Board;
  // null for the built-in sample, which has no photo.
  photo: { uri: string; width: number; height: number } | null;
  texts: Text[];
  timings: { step: string; ms: number }[];
  // Retained for instant (<5ms) progressive re-builds when optional vision enhancer refines OCR/labels.
  ink?: Ink;
};

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let o = 0;
  for (let i = 0; i < clean.length; i++) {
    value = (value << 6) | BASE64.indexOf(clean[i]!);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (value >> bits) & 0xff;
    }
  }
  return out.subarray(0, o);
}

// Camera frames are checked and thrown away: nothing piles up, and no video of
// the class stays on the phone.
export function forget(uri: string) {
  try {
    new File(uri).delete();
  } catch {
    // Already gone; nothing to clean up.
  }
}

// Board photos are kept on disk only while they are shown. Nothing is shown
// at launch, so anything left (after a crash, say) is deleted: these are
// photos of a classroom.
export function forgetOldPhotos() {
  try {
    const folder = new Directory(Paths.cache, "ImageManipulator");
    if (folder.exists) for (const item of folder.list()) item.delete();
  } catch {
    // Nothing to clean up.
  }
}

// Renders and saves a JPEG, releasing the native context and image handles as
// soon as the file is written. Live checking reads frames continuously, and a
// leaked native bitmap per frame is what ran a tester's Galaxy A55 out of
// memory.
async function saveJpeg(uri: string, change: (context: ImageManipulatorContext) => void, compress: number): Promise<ImageResult> {
  const context = ImageManipulator.manipulate(uri);
  let rendered: ImageRef | null = null;
  try {
    change(context);
    rendered = await context.renderAsync();
    return await rendered.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
  } finally {
    rendered?.release?.();
    context.release?.();
  }
}

// A small grayscale copy of a photo, for the live camera's quick checks.
export async function smallGray(uri: string, side: number) {
  const image = await saveJpeg(uri, (context) => context.resize({ width: side, height: null }), 0.8);
  forget(image.uri);
  const decoded = jpeg.decode(fromBase64(image.base64!), { useTArray: true, formatAsRGBA: true });
  return toGray(new Uint8Array(decoded.data.buffer, decoded.data.byteOffset, decoded.data.byteLength), decoded.width, decoded.height, side);
}

export async function readPhoto(
  source: { uri: string; width: number; height: number },
  recognize: Recognize,
): Promise<Reading> {
  const timings: Reading["timings"] = [];
  let mark = Date.now();
  const lap = (step: string) => {
    const now = Date.now();
    timings.push({ step, ms: now - mark });
    mark = now;
  };

  const image = await saveJpeg(
    source.uri,
    (context) => {
      if (Math.max(source.width, source.height) > OCR_SIDE) context.resize(source.width >= source.height ? { width: OCR_SIDE, height: null } : { width: null, height: OCR_SIDE });
    },
    0.92,
  );
  lap("Perkecil foto");

  const decoded = jpeg.decode(fromBase64(image.base64!), { useTArray: true, formatAsRGBA: true });
  const rgba = new Uint8Array(decoded.data.buffer, decoded.data.byteOffset, decoded.data.byteLength);
  lap("Buka piksel");

  const detections = await recognize({ data: rgba, width: decoded.width, height: decoded.height, format: "rgba", layout: "hwc" });
  lap("Baca tulisan (PP-OCRv6)");

  const gray = toGray(rgba, decoded.width, decoded.height, INK_SIDE);
  const scale = gray.width / decoded.width;
  let texts = toTexts(detections, gray, scale);
  const ink = findInk(gray, texts.map((t) => t.rect));
  lap("Cari garis (tanpa AI)");

  let board = buildBoard(ink, texts);
  lap("Susun papan");

  const axes = board.lines.filter((l) => l.role === "axis");
  if (axes.length) {
    texts = withCloserLook(texts, toTexts(await readAlongAxes(source, decoded, axes, recognize), gray, scale));
    // What is still unread beside the axes, read one mark at a time.
    const toGrayPoint = (p: Point) => ({ x: (p.x / 1000) * gray.width, y: (p.y / 1000) * gray.height });
    const lines = axes.map((l) => ({ a: toGrayPoint(l.points[0]!), b: toGrayPoint(l.points.at(-1)!) }));
    const unread: Mark[] = [];
    for (const mark of unreadMarks(gray, lines, texts)) {
      const pad = mark.rect.h * 0.8;
      const part = { x: (mark.rect.x - pad) / scale, y: (mark.rect.y - pad) / scale, width: (mark.rect.w + 2 * pad) / scale, height: (mark.rect.h + 2 * pad) / scale };
      const zoom = Math.max(2, Math.min(8, MARK_HEIGHT / (mark.rect.h / scale)));
      const onMark = (t: Text) => Math.abs(t.rect.x + t.rect.w / 2 - (mark.rect.x + mark.rect.w / 2)) <= mark.rect.w / 2 + pad / 2 && Math.abs(t.rect.y + t.rect.h / 2 - (mark.rect.y + mark.rect.h / 2)) <= mark.rect.h / 2 + pad / 2;
      const read = toTexts((await readPart(source, decoded, part, zoom, recognize)).filter((d) => NUMBERS.test(d.text.trim())), gray, scale).filter(onMark);
      if (read.length) texts.push(...read);
      else if (mark.guess) texts.push({ text: mark.guess, confidence: SURE, rect: mark.rect });
      else unread.push(mark);
    }
    texts = fixScales(lines, texts, gray, unread);
    board = buildBoard(ink, texts);
  }
  lap("Baca angka di sumbu");

  return { board, photo: { uri: image.uri, width: decoded.width, height: decoded.height }, texts, timings, ink };
}

// The reader misses small lone numbers on an axis's scale (seen on a tester's
// paper graphs: "1", "3" and "-2", about 15 px tall in the reader's picture,
// were never found, even with no confidence cut-off). Read a band along each
// axis again at three times the size, for its numbers only. A finding the
// axis runs through is a tick mark read as "1", not a number.
// Widened to 8.5% so multi-character decimals like "0.5" beside a y axis are
// never clipped, and the axis line itself is masked out in the zoomed crop so
// horizontal tick marks ("-|") do not merge with numbers as a trailing "7".
const ZOOM = 3;
const BAND = 0.095; // of the picture's longer side, on each side of the axis
// A mark read on its own is shown about this tall, in px: big for the reader.
const MARK_HEIGHT = 48;
// One number, or negative numbers run together ("-2-1").
const NUMBERS = /^(?:[-−–—]?\d+(?:[.,]\d+)?)+$/;

// Paints over the axis line in a zoomed RGBA crop with the crop's median
// background colour so tick-axis corners ("-|") do not merge into adjacent
// scale numbers (e.g. "0.2" + "-|" being read as "0.27").
function maskAxisAndTicks(
  data: Uint8Array,
  width: number,
  height: number,
  a: Point,
  b: Point,
  radius: number,
  tickReach: number,
  maxTickThickness: number,
) {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const step = Math.max(1, Math.floor((width * height) / 400));
  for (let i = 0; i < width * height; i += step) {
    rs.push(data[i * 4]!);
    gs.push(data[i * 4 + 1]!);
    bs.push(data[i * 4 + 2]!);
  }
  rs.sort((p, q) => p - q);
  gs.sort((p, q) => p - q);
  bs.sort((p, q) => p - q);
  const bgR = rs[rs.length >> 1] ?? 220;
  const bgG = gs[gs.length >> 1] ?? 220;
  const bgB = bs[bs.length >> 1] ?? 220;
  const bgLuma = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1) return;
  const len = Math.sqrt(lenSq);
  const ux = dx / len;
  const uy = dy / len;

  const darkAt = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    const r = data[idx]!;
    const g = data[idx + 1]!;
    const b = data[idx + 2]!;
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    // A blue, red or green marker axis can have a luma close to the board's
    // while being clearly not the board: its channels are far from the
    // background's, and its darkest channel is well under the board.
    const colorDiff = Math.max(Math.abs(bgR - r), Math.abs(bgG - g), Math.abs(bgB - b));
    return luma < bgLuma - 28 || (colorDiff > 36 && Math.min(r, g, b) < bgLuma - 16);
  };
  const paintBg = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    data[idx] = bgR;
    data[idx + 1] = bgG;
    data[idx + 2] = bgB;
  };

  // 1. Identify and erase thin tick stubs attached to the axis shaft (within
  //    tickReach perpendicular px) before painting over the shaft itself.
  const corridor = radius + tickReach;
  const cx0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - corridor));
  const cx1 = Math.min(width - 1, Math.ceil(Math.max(a.x, b.x) + corridor));
  const cy0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - corridor));
  const cy1 = Math.min(height - 1, Math.ceil(Math.max(a.y, b.y) + corridor));
  const cw = cx1 - cx0 + 1;
  const ch = cy1 - cy0 + 1;
  if (cw > 0 && ch > 0) {
    const visited = new Uint8Array(cw * ch);
    const perpOf = (x: number, y: number) => -(x - a.x) * uy + (y - a.y) * ux;
    const alongOf = (x: number, y: number) => (x - a.x) * ux + (y - a.y) * uy;
    const seedBand = radius + 2;

    for (let y = cy0; y <= cy1; y++) {
      for (let x = cx0; x <= cx1; x++) {
        const li = (y - cy0) * cw + (x - cx0);
        if (visited[li]) continue;
        const pAbs = Math.abs(perpOf(x, y));
        if (pAbs < radius - 1 || pAbs > seedBand || !darkAt(x, y)) continue;
        // BFS outward from the axis boundary along connected dark pixels inside tickReach.
        const queue: number[] = [x, y];
        visited[li] = 1;
        const stub: number[] = [];
        let minAlong = alongOf(x, y);
        let maxAlong = minAlong;
        for (let q = 0; q < queue.length; q += 2) {
          const qx = queue[q]!;
          const qy = queue[q + 1]!;
          stub.push(qx, qy);
          const al = alongOf(qx, qy);
          if (al < minAlong) minAlong = al;
          if (al > maxAlong) maxAlong = al;
          for (let ny = Math.max(cy0, qy - 1); ny <= Math.min(cy1, qy + 1); ny++) {
            for (let nx = Math.max(cx0, qx - 1); nx <= Math.min(cx1, qx + 1); nx++) {
              const nli = (ny - cy0) * cw + (nx - cx0);
              if (visited[nli]) continue;
              const npAbs = Math.abs(perpOf(nx, ny));
              if (npAbs < radius - 1 || npAbs > corridor || !darkAt(nx, ny)) continue;
              visited[nli] = 1;
              queue.push(nx, ny);
            }
          }
        }
        // Erase only thin stubs (ticks), leaving tall digits that happen to brush the axis.
        if (maxAlong - minAlong <= maxTickThickness) {
          for (let k = 0; k < stub.length; k += 2) paintBg(stub[k]!, stub[k + 1]!);
        }
      }
    }
  }

  // 2. Paint over the axis shaft itself.
  const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - radius));
  const x1 = Math.min(width - 1, Math.ceil(Math.max(a.x, b.x) + radius));
  const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - radius));
  const y1 = Math.min(height - 1, Math.ceil(Math.max(a.y, b.y) + radius));
  const rSq = radius * radius;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / lenSq));
      const px = a.x + t * dx;
      const py = a.y + t * dy;
      if ((x - px) ** 2 + (y - py) ** 2 <= rSq) paintBg(x, y);
    }
  }
}

async function readAlongAxes(
  source: { uri: string; width: number; height: number },
  picture: { width: number; height: number },
  axes: Board["lines"],
  recognize: Recognize,
): Promise<OcrDetection[]> {
  const { width: W, height: H } = picture;
  const pad = BAND * Math.max(W, H);
  const out: OcrDetection[] = [];
  for (const axis of axes) {
    const [a, b] = [axis.points[0]!, axis.points[axis.points.length - 1]!].map((p) => ({ x: (p.x / 1000) * W, y: (p.y / 1000) * H })) as [Point, Point];
    const x = Math.min(a.x, b.x) - pad;
    const y = Math.min(a.y, b.y) - pad;
    const part = { x, y, width: Math.max(a.x, b.x) + pad - x, height: Math.max(a.y, b.y) + pad - y };
    const found = await readPart(source, picture, part, ZOOM, recognize, { a, b });
    out.push(...found.filter((d) => NUMBER.test(d.text.trim()) && !crossedBy(d.quad, a, b, d.text.trim() === "1" ? 1 / 3 : 0)));
  }
  return out;
}

// Reads a part of the reader's picture again, zoom times larger, cut from the
// original photo so a larger one gives real detail. Findings come back in the
// reader picture's pixels.
async function readPart(
  source: { uri: string; width: number; height: number },
  picture: { width: number; height: number },
  part: { x: number; y: number; width: number; height: number },
  zoom: number,
  recognize: Recognize,
  maskAxis?: { a: Point; b: Point },
): Promise<OcrDetection[]> {
  const x = Math.max(0, Math.round(part.x));
  const y = Math.max(0, Math.round(part.y));
  const width = Math.min(picture.width, Math.round(part.x + part.width)) - x;
  const height = Math.min(picture.height, Math.round(part.y + part.height)) - y;
  if (width < 2 || height < 2) return [];
  const k = source.width / picture.width; // original photo pixels per reader pixel
  const crop = { originX: Math.round(x * k), originY: Math.round(y * k), width: Math.round(width * k), height: Math.round(height * k) };
  crop.width = Math.min(source.width - crop.originX, crop.width);
  crop.height = Math.min(source.height - crop.originY, crop.height);
  const image = await saveJpeg(source.uri, (context) => context.crop(crop).resize({ width: Math.round(width * zoom), height: null }), 0.92);
  forget(image.uri);
  const decoded = jpeg.decode(fromBase64(image.base64!), { useTArray: true, formatAsRGBA: true });
  const data = new Uint8Array(decoded.data.buffer, decoded.data.byteOffset, decoded.data.byteLength);
  if (maskAxis) {
    const toZoom = (p: Point) => ({ x: ((p.x - x) / width) * decoded.width, y: ((p.y - y) / height) * decoded.height });
    const zoomFactor = decoded.width / width;
    const radius = Math.max(5, Math.round(zoomFactor * 6));
    const tickReach = Math.round(zoomFactor * 18);
    const maxTickThickness = Math.round(zoomFactor * 11);
    maskAxisAndTicks(data, decoded.width, decoded.height, toZoom(maskAxis.a), toZoom(maskAxis.b), radius, tickReach, maxTickThickness);
  }
  stretchCropContrast(data, decoded.width, decoded.height);
  const found = await recognize({ data, width: decoded.width, height: decoded.height, format: "rgba", layout: "hwc" });
  const back = width / decoded.width; // reader pixels per zoomed pixel
  const place = (p: Point) => ({ x: x + p.x * back, y: y + p.y * back });
  return found.map((d) => ({ ...d, quad: [place(d.quad[0]), place(d.quad[1]), place(d.quad[2]), place(d.quad[3])] }));
}

// Whether the segment a-b runs through the box around these points, grown by
// a share of its size: the point of the segment nearest the box's middle lies
// inside. A tick drawn on one side of the axis only touches it, and a tick
// only passes for a "1"; other numbers may be written right against the axis.
function crossedBy(points: readonly Point[], a: Point, b: Point, grow: number) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const m = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * grow;
  const [x0, x1, y0, y1] = [Math.min(...xs) - m, Math.max(...xs) + m, Math.min(...ys) - m, Math.max(...ys) + m];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, (((x0 + x1) / 2 - a.x) * dx + ((y0 + y1) / 2 - a.y) * dy) / (dx * dx + dy * dy || 1)));
  const px = a.x + t * dx;
  const py = a.y + t * dy;
  return px >= x0 && px <= x1 && py >= y0 && py <= y1;
}

// The reader's findings as texts in the ink picture's pixels.
function toTexts(found: OcrDetection[], gray: Gray, scale: number): Text[] {
  return found
    .map((d) => {
      const xs = d.quad.map((p) => p.x * scale);
      const ys = d.quad.map((p) => p.y * scale);
      const left = Math.min(...xs);
      const top = Math.min(...ys);
      return { text: d.text, confidence: d.confidence, rect: { x: left, y: top, w: Math.max(...xs) - left, h: Math.max(...ys) - top } };
    })
    .filter((t) => looksLikeText(t, gray.width, gray.height))
    .flatMap((t) => splitNumbers(t, gray));
}

// Gently stretches luminance (2nd-98th percentile) on zoomed OCR crops so thin
// ballpoint digits under phone shadows stand out cleanly for PP-OCRv6.
function stretchCropContrast(rgba: Uint8Array, width: number, height: number) {
  const n = width * height;
  if (n < 16) return;
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const lum = Math.round(rgba[o]! * 0.299 + rgba[o + 1]! * 0.587 + rgba[o + 2]! * 0.114);
    hist[lum]! += 1;
  }
  const lowTarget = Math.max(1, Math.floor(n * 0.02));
  const highTarget = Math.max(lowTarget + 1, Math.floor(n * 0.98));
  let lo = 0;
  let hi = 255;
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v]!;
    if (acc >= lowTarget) {
      lo = v;
      break;
    }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v]!;
    if (acc >= highTarget) {
      hi = v;
      break;
    }
  }
  const span = hi - lo;
  if (span < 16 || span >= 220) return;
  const scale = 255 / span;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    rgba[o] = Math.max(0, Math.min(255, Math.round((rgba[o]! - lo) * scale)));
    rgba[o + 1] = Math.max(0, Math.min(255, Math.round((rgba[o + 1]! - lo) * scale)));
    rgba[o + 2] = Math.max(0, Math.min(255, Math.round((rgba[o + 2]! - lo) * scale)));
  }
}
