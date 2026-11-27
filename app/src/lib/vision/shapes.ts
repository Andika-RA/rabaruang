// Names a closed shape from the corners of its outline, with the words used in
// Indonesian school maths. Fixed rules, no AI.

import type { Point } from "../board";

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

export function polygonArea(points: Point[]) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

// Degrees the outline turns at corner i: 0 on a straight run, 90 at a box corner.
function turn(points: Point[], i: number) {
  const n = points.length;
  const a = points[(i - 1 + n) % n]!;
  const b = points[i]!;
  const c = points[(i + 1) % n]!;
  const u = Math.atan2(b.y - a.y, b.x - a.x);
  const v = Math.atan2(c.y - b.y, c.x - b.x);
  const d = Math.abs(((v - u) * 180) / Math.PI) % 360;
  return d > 180 ? 360 - d : d;
}

// Keeps only the real corners of a traced outline: drops points that hardly
// change the area (a hand's wobble along a side), then points where the
// outline barely turns (a slight kink in a long side).
export function corners(outline: Point[]): Point[] {
  const points = [...outline];
  const total = polygonArea(points);
  while (points.length > 3) {
    let best = -1;
    let bestArea = Infinity;
    for (let i = 0; i < points.length; i++) {
      const n = points.length;
      const area = Math.abs(cross(points[(i - 1 + n) % n]!, points[i]!, points[(i + 1) % n]!)) / 2;
      if (area < bestArea) {
        best = i;
        bestArea = area;
      }
    }
    if (bestArea > total * 0.02) break;
    points.splice(best, 1);
  }
  for (let i = 0; points.length > 3 && i < points.length; ) {
    if (turn(points, i) < 25) points.splice(i, 1);
    else i++;
  }
  // A thick stroke rounds a sharp corner into two corners close together.
  // Join them where the sides on either side meet.
  const size = Math.max(...points.flatMap((a) => points.map((b) => dist(a, b))));
  for (let i = 0; points.length > 3 && i < points.length; ) {
    const n = points.length;
    const b = points[i]!;
    const c = points[(i + 1) % n]!;
    if (dist(b, c) >= size * 0.1) {
      i++;
      continue;
    }
    const meet = intersection(points[(i - 1 + n) % n]!, b, c, points[(i + 2) % n]!);
    const middle = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
    points.splice(i, 1, meet && dist(meet, middle) < size * 0.25 ? meet : middle);
    points.splice((i + 1) % points.length, 1);
    i = 0;
  }
  return points;
}

// Where line a-b meets line c-d, or null when they are parallel.
function intersection(a: Point, b: Point, c: Point, d: Point): Point | null {
  const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den;
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}

const SIDES = ["", "", "", "tiga", "empat", "lima", "enam", "tujuh", "delapan"];

// Smallest convex polygon around the points, in order.
export function hull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

export function nameShape(outline: Point[]): string {
  // A hand's wobble can leave a small dent in a side. A shape that still fills
  // nearly all of its convex hull is named by that hull; a star fills far less.
  const wrapped = hull(outline);
  const points = wrapped.length >= 3 && polygonArea(outline) > 0.93 * polygonArea(wrapped) ? wrapped : outline;
  const n = points.length;
  const side = (i: number) => dist(points[i % n]!, points[(i + 1) % n]!);
  const equal = (a: number, b: number) => Math.max(a, b) / Math.min(a, b) < 1.15;
  // Inside angle at corner i, in degrees.
  const angle = (i: number) => 180 - turn(points, i);
  const right = (i: number) => Math.abs(angle(i) - 90) <= 10;
  const signs = points.map((_, i) => Math.sign(cross(points[(i - 1 + n) % n]!, points[i]!, points[(i + 1) % n]!)));
  const convex = signs.every((s) => s === signs[0]);

  if (n === 3) {
    const pairs = [0, 1, 2].filter((i) => equal(side(i), side(i + 1))).length;
    if (pairs === 3) return "segitiga sama sisi";
    if ([0, 1, 2].some(right)) return pairs ? "segitiga siku-siku sama kaki" : "segitiga siku-siku";
    return pairs ? "segitiga sama kaki" : "segitiga";
  }
  if (!convex) {
    // A star's outline goes out and in by turns: every other corner points inward.
    const alternates = n >= 8 && n % 2 === 0 && signs.every((s, i) => s !== signs[(i + 1) % n]);
    return alternates ? "bintang" : "bentuk tertutup";
  }
  if (n === 4) {
    // Sides i and i+2 face each other; parallel when within 10 degrees.
    const parallel = (i: number) => {
      const a = points[i]!;
      const b = points[(i + 1) % 4]!;
      const c = points[(i + 2) % 4]!;
      const d = points[(i + 3) % 4]!;
      const sin = Math.abs((b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x)) / (dist(a, b) * dist(c, d));
      return sin < Math.sin(Math.PI / 18);
    };
    const same = [0, 1, 2, 3].every((i) => equal(side(i), side(i + 1)));
    if (parallel(0) && parallel(1)) {
      if ([0, 1, 2, 3].every(right)) return same ? "persegi" : "persegi panjang";
      return same ? "belah ketupat" : "jajar genjang";
    }
    if (parallel(0) || parallel(1)) return "trapesium";
    if ((equal(side(0), side(1)) && equal(side(2), side(3))) || (equal(side(1), side(2)) && equal(side(3), side(0)))) return "layang-layang";
    return "segi empat";
  }
  return n < SIDES.length ? `segi ${SIDES[n]}` : "bentuk tertutup";
}
