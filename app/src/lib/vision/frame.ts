// Decides from small camera frames when the board is worth reading: something is
// drawn, the picture is sharp, and the phone has stopped moving. No AI.

import { inkMask, type Gray } from "./ink";

// places: how much ink each cell of a grid over the frame holds.
export type FrameCheck = { sharpness: number; change: number; ink: number; places: Float32Array };
export type FrameState = "kosong" | "buram" | "goyang" | "siap";

// Starting points to tune with real phones; the live screen shows the numbers.
export const LIMITS = {
  sharpness: 30,
  change: 0.3,
  inkMin: 0.003,
  inkMax: 0.25,
  steadyFrames: 2,
  // Watching after the first reading.
  inkGrowth: 0.25, // read again when the ink changes by this share (new drawing, erasing)
  inkMoved: 0.6, // or when the ink moved this much to other places (redrawn as something else)
  inkFrames: 5, // both are the median of this many recent frames
  rereadMinMs: 3000, // never sooner than this after the last reading
  rereadMaxMs: 30000, // and at least this often while the board is in view
  lostMs: 3000, // board out of view this long: tell the user changes are not watched
};

// A measure of the board as it is now: the median of the recent frames, so one
// frame with stronger glare or moire (seen on a Galaxy A55: ink share 0.8%
// jumping to 1.5% on a still phone) does not count as a change.
export function settled(recent: number[]): number {
  const sorted = recent.slice(-LIMITS.inkFrames).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

// Whether the board looks different from when it was read. Ink share barely
// moves when the hand drifts, but jumps when the lecturer draws or erases. A
// drawing erased and redrawn as something else can keep its ink share (seen on
// a Galaxy A55: a parabola replaced by a square waited 30 s), but its ink moves
// to other places.
export function inkChanged(inkNow: number, inkAtRead: number, movedNow: number): boolean {
  return Math.abs(inkNow - inkAtRead) > inkAtRead * LIMITS.inkGrowth || movedNow > LIMITS.inkMoved;
}

// Whether a frame is worth a full reading: the board changed, or a slow safety
// re-read is due to catch what the change checks miss.
export function needsReread(changed: boolean, msSinceRead: number): boolean {
  if (msSinceRead < LIMITS.rereadMinMs) return false;
  return changed || msSinceRead >= LIMITS.rereadMaxMs;
}

const GRID = 48; // a GRID x GRID grid over the frame
const SLIDE = 3; // cells a drawing may shift between frames and still be the same

// How much ink each cell of a grid over the frame holds.
export function inkPlaces(mask: Uint8Array, width: number, height: number): Float32Array {
  const counts = new Float32Array(GRID * GRID);
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const column = Math.floor(((i % width) * GRID) / width);
    const row = Math.floor((Math.floor(i / width) * GRID) / height);
    counts[row * GRID + column]! += 1;
  }
  return counts;
}

// How differently the ink is spread in two frames, 0-1, after sliding one
// over the other to where they match best: a drifting hand moves the whole
// drawing, a new drawing puts ink in other places. Tuned on the 30 test boards
// seen as small as from a seat: drift and a 4% zoom stay under 0.5; nine in ten
// pairs of different boards score more.
export function moved(a: Float32Array, b: Float32Array): number {
  let best = 1;
  for (let sy = -SLIDE; sy <= SLIDE; sy++)
    for (let sx = -SLIDE; sx <= SLIDE; sx++) {
      let diff = 0;
      let total = 0;
      for (let y = 0; y < GRID; y++)
        for (let x = 0; x < GRID; x++) {
          const bx = x + sx;
          const by = y + sy;
          const other = bx >= 0 && by >= 0 && bx < GRID && by < GRID ? b[by * GRID + bx]! : 0;
          const mine = a[y * GRID + x]!;
          diff += Math.abs(mine - other);
          total += mine + other;
        }
      if (total) best = Math.min(best, diff / total);
    }
  return best;
}

// Variance of the Laplacian: high when edges are crisp, low when blurred.
export function sharpness(gray: Gray): number {
  const { data, width: w, height: h } = gray;
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = 4 * data[i]! - data[i - 1]! - data[i + 1]! - data[i - w]! - data[i + w]!;
      sum += v;
      sumSq += v * v;
      n++;
    }
  }
  if (!n) return 0;
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

// Share of ink that moved more than 1 px between two frames, 0-1. Comparing the
// ink, not all pixels, keeps a thin curve on a big blank board from looking still.
export function change(a: Gray, b: Gray): number {
  if (a.width !== b.width || a.height !== b.height) return 1;
  const ma = strongInk(a);
  const mb = strongInk(b);
  const near = (mask: Uint8Array, i: number) => {
    const x = i % a.width;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const j = i + dy * a.width + dx;
        if (nx >= 0 && nx < a.width && j >= 0 && j < mask.length && mask[j]) return true;
      }
    return false;
  };
  let ink = 0;
  let moved = 0;
  for (let i = 0; i < ma.length; i++) {
    if (ma[i]) {
      ink++;
      if (!near(mb, i)) moved++;
    }
    if (mb[i]) {
      ink++;
      if (!near(ma, i)) moved++;
    }
  }
  return ink ? moved / ink : 0;
}

// Ink that stands out the way the drawing does. A photographed screen adds
// moire that flickers from frame to frame (seen on a Galaxy A55: ink share
// jumping between 2.7% and 6% on a still phone). Moire is far fainter than the
// drawing, so frame checks count only pixels at least half as strong as the
// drawing's own ink, and never fainter than twice the ink threshold.
export function strongInk(gray: Gray): Uint8Array {
  const { data, strength } = inkMask(gray);
  const histogram = new Uint32Array(256);
  let total = 0;
  for (let i = 0; i < data.length; i++) {
    if (!data[i]) continue;
    histogram[strength[i]!]!++;
    total++;
  }
  let top = 0;
  for (let v = 255, seen = 0; v >= 0; v--) {
    seen += histogram[v]!;
    if (seen >= total * 0.05) {
      top = v;
      break;
    }
  }
  const floor = Math.max(24, top * 0.5);
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = data[i] && strength[i]! >= floor ? 1 : 0;
  return out;
}

const share = (mask: Uint8Array) => mask.reduce((sum, v) => sum + v, 0) / mask.length;

export function inkShare(gray: Gray): number {
  return share(strongInk(gray));
}

export function checkFrame(gray: Gray, previous: Gray | null): FrameCheck {
  const ink = strongInk(gray);
  return {
    sharpness: sharpness(gray),
    change: previous ? change(gray, previous) : 1,
    ink: share(ink),
    places: inkPlaces(ink, gray.width, gray.height),
  };
}

// steady counts how many checks in a row the phone has been still and sharp.
export function judge(check: FrameCheck, steady: number): { state: FrameState; steady: number } {
  if (check.ink < LIMITS.inkMin || check.ink > LIMITS.inkMax) return { state: "kosong", steady: 0 };
  if (check.sharpness < LIMITS.sharpness) return { state: "buram", steady: 0 };
  if (check.change > LIMITS.change) return { state: "goyang", steady: 0 };
  const next = steady + 1;
  return { state: next >= LIMITS.steadyFrames ? "siap" : "goyang", steady: next };
}
