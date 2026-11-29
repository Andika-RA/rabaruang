/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { Point } from "../board";
import { findInk, inkMask, toGray, type Gray } from "./ink";

const W = 400;
const H = 300;

// A photo-like grey board: a light board with optional grain, from a fixed seed.
function board(light = 225, grain = 0): Gray {
  const data = new Uint8Array(W * H);
  let seed = 11;
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    data[i] = light + (grain ? (seed % (2 * grain + 1)) - grain : 0);
  }
  return { data, width: W, height: H };
}

// A marker stroke of the given radius, as a finger would leave it.
function stroke(gray: Gray, points: Point[], radius = 2, value = 50) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2));
    for (let s = 0; s <= steps; s++) {
      const cx = a.x + ((b.x - a.x) * s) / steps;
      const cy = a.y + ((b.y - a.y) * s) / steps;
      for (let y = Math.floor(cy - radius); y <= cy + radius; y++)
        for (let x = Math.floor(cx - radius); x <= cx + radius; x++)
          if (x >= 0 && y >= 0 && x < gray.width && y < gray.height && (x - cx) ** 2 + (y - cy) ** 2 <= radius * radius) gray.data[y * gray.width + x] = value;
    }
  }
}

function box(gray: Gray, x0: number, y0: number, x1: number, y1: number, value: number) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) gray.data[y * gray.width + x] = value;
}

// Ink pixels inside a rectangle of the mask.
function inkIn(mask: { data: Uint8Array; width: number }, x0: number, y0: number, x1: number, y1: number) {
  let n = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) n += mask.data[y * mask.width + x]!;
  return n;
}

function total(mask: { data: Uint8Array }) {
  let n = 0;
  for (const v of mask.data) n += v;
  return n;
}

function photo(width: number, height: number, paint: (x: number, y: number) => readonly [number, number, number]) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b] = paint(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  return data;
}

const luma = ([r, g, b]: readonly [number, number, number]) => 0.299 * r + 0.587 * g + 0.114 * b;

describe("toGray", () => {
  test("neutral grey, black and white keep their value exactly", () => {
    for (const v of [0, 60, 128, 200, 255]) {
      const gray = toGray(photo(8, 8, () => [v, v, v] as const), 8, 8, 8);
      expect([...gray.data].every((d) => d === v)).toBe(true);
    }
  });

  // On a whiteboard a saturated marker is much darker than its luma says:
  // a red marker at luma 74 reads as grey 74, barely darker than the board.
  test("a saturated marker on a light board gains contrast against the board", () => {
    const markers = [
      [210, 20, 20],
      [250, 150, 30],
      [80, 160, 230],
    ] as const;
    for (const marker of markers) {
      const gray = toGray(photo(40, 40, (x) => (x < 20 ? ([240, 240, 240] as const) : marker)), 40, 40, 40);
      expect(gray.data[10 * 40 + 5]).toBe(240);
      expect(gray.data[10 * 40 + 30]!).toBeLessThan(Math.round(luma(marker)) - 20);
    }
  });

  test("a light board stays light even with a large coloured patch", () => {
    // Three quarters board, one quarter saturated blue: the median is light,
    // so the blue is pulled down the light-board way, not pushed up.
    const gray = toGray(photo(40, 40, (x) => (x < 30 ? ([235, 235, 235] as const) : ([30, 60, 200] as const))), 40, 40, 40);
    expect(gray.data[10 * 40 + 35]!).toBeLessThan(80);
  });

  test("bright coloured chalk on a dark board is lifted, not flattened", () => {
    // A quarter chalk on a dark board: the median is still the board.
    const chalk = [230, 70, 60] as const;
    const gray = toGray(photo(40, 40, (x) => (x < 30 ? ([25, 25, 25] as const) : chalk)), 40, 40, 40);
    expect(gray.data[10 * 40 + 5]).toBe(25);
    expect(gray.data[10 * 40 + 35]!).toBeGreaterThan(Math.round(luma(chalk)) + 40);
  });
});

describe("inkMask noise floor", () => {
  test("a faint thin stroke on a clean whiteboard is kept, not lost to a fixed 12", () => {
    // 2 px thick, 11 levels under the board: above 9 but under 12 once the
    // local mean has absorbed a little of the stroke.
    const gray = board(225);
    box(gray, 60, 140, 340, 141, 214);
    expect(inkIn(inkMask(gray), 60, 140, 340, 141)).toBeGreaterThan(400);
    expect(inkIn(inkMask(gray, 12), 60, 140, 340, 141)).toBe(0);
    // An explicit contrast is still respected, for the callers that pass one.
    expect(inkIn(inkMask(gray, 9), 60, 140, 340, 141)).toBeGreaterThan(400);
  });

  test("grain and glare ripples raise the floor so they do not speckle the mask", () => {
    // A phone photo of a whiteboard: +/-14 levels of sensor grain, and a real
    // marker line 40 levels under the board.
    const gray = board(225, 14);
    box(gray, 60, 150, 340, 152, 185);
    const adaptive = inkMask(gray);
    const fixed = inkMask(gray, 12);
    // The line itself survives whole.
    expect(inkIn(adaptive, 60, 150, 340, 152)).toBeGreaterThan(700);
    let missing = 0;
    for (let x = 80; x <= 320; x++) if (!inkIn(adaptive, x, 149, x, 153)) missing++;
    expect(missing).toBe(0);
    // Grain is not ink: the adaptive floor leaves far less behind than a fixed 12.
    expect(total(adaptive)).toBeLessThan(total(fixed) / 3);
  });
});

describe("straightLines", () => {
  test("a 2 px dry-erase skip does not split a long axis in two", () => {
    const gray = board(225);
    stroke(gray, [{ x: 60, y: 150 }, { x: 340, y: 150 }], 3, 50);
    // The marker skipped over two pixels, as dry erase pens do.
    box(gray, 198, 144, 199, 156, 225);
    const ink = findInk(gray, []);
    expect(ink.horizontal).toHaveLength(1);
    const line = ink.horizontal[0]!;
    expect(Math.min(line.a.x, line.b.x)).toBeLessThan(75);
    expect(Math.max(line.a.x, line.b.x)).toBeGreaterThan(325);
  });

  test("a line tilted about 11 degrees by the camera is still an axis", () => {
    // 0.19 is past the old 0.18 limit, and matches a phone photo taken from
    // the side of a desk (thick = 3 over half = 15).
    const gray = board(225);
    stroke(gray, [{ x: 100, y: 220 }, { x: 300, y: 182 }], 2, 50);
    const ink = findInk(gray, []);
    expect(ink.horizontal).toHaveLength(1);
    const line = ink.horizontal[0]!;
    expect(Math.min(line.a.x, line.b.x)).toBeLessThan(115);
    expect(Math.max(line.a.x, line.b.x)).toBeGreaterThan(285);
  });
});
