// Stage 3: which strokes are the data series, and where its vertices are.
// Colour is the strongest cue on a screen (a purple line and blue dots over
// neutral dashed gridlines); without colour, the longest non-straight stroke
// is the series. Markers and bars are found as compact blobs so their centres,
// not their outlines, become the vertices.

import type { Point } from "../board";
import { components, type ColorPlanes, type Ink, type Mask, type Rect } from "./ink";
import { chromeAt, surfaceInside, type Surface } from "./surface";

export type SeriesKind = "line" | "bars";

export type SeriesInfo = {
  kind: SeriesKind;
  // Vertices in ink pixels, ordered left to right.
  points: Point[];
  // Median colour of the series strokes (0..255 planes), when colour was read.
  color?: [number, number, number];
  // Bars: their rectangles in ink pixels; baseline: the common bottom edge.
  bars?: Rect[];
  baseline?: number;
  // The stroke ran into the edge of the readable surface and was cut off.
  clipped?: boolean;
};

// Ramer-Douglas-Peucker: the corners of a polyline, which are the data points
// of a piecewise-linear chart. Points between corners add precision but not
// information, and extra vertices would count against the series metrics.
export function simplifyPolyline(points: Point[], epsilon: number): Point[] {
  if (points.length <= 2) return points;
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const length = Math.hypot(dx, dy) || 1;
  let far = -1;
  let farDistance = -1;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]!;
    const distance = Math.abs((p.x - first.x) * dy - (p.y - first.y) * dx) / length;
    if (distance > farDistance) {
      far = i;
      farDistance = distance;
    }
  }
  if (far < 0 || farDistance <= epsilon) return [first, last];
  const left = simplifyPolyline(points.slice(0, far + 1), epsilon);
  const right = simplifyPolyline(points.slice(far), epsilon);
  return [...left.slice(0, -1), ...right];
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[sorted.length >> 1]!;
}

function inRect(r: Rect, x: number, y: number, pad = 0): boolean {
  return x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;
}

function chromaAt(color: ColorPlanes, i: number): number {
  const r = color.r[i]!;
  const g = color.g[i]!;
  const b = color.b[i]!;
  return Math.max(r, g, b) - Math.min(r, g, b);
}

// Longest non-straight stroke, for paper and whiteboards where there is no
// colour to separate the series from axes and gridlines.
function achromaticSeries(ink: Ink, surface?: Surface): SeriesInfo | null {
  const rect = surface && surface.confidence >= 0.45 ? surfaceInside(surface) : { x: 0, y: 0, w: ink.width, h: ink.height };
  let best: { points: Point[]; length: number } | null = null;
  for (const stroke of ink.strokes) {
    if (stroke.straight || stroke.points.length < 3) continue;
    const inside = stroke.points.filter((p) => inRect(rect, p.x, p.y, 2));
    if (inside.length < 3) continue;
    let length = 0;
    for (let i = 1; i < inside.length; i++) length += Math.hypot(inside[i]!.x - inside[i - 1]!.x, inside[i]!.y - inside[i - 1]!.y);
    if (!best || length > best.length) best = { points: inside, length };
  }
  if (!best || best.length < Math.hypot(ink.width, ink.height) * 0.08) return null;
  const epsilon = Math.hypot(ink.width, ink.height) * 0.008;
  const points = simplifyPolyline(best.points, epsilon);
  return points.length >= 2 ? { kind: "line", points } : null;
}

function saturationAt(color: ColorPlanes, i: number): number {
  const r = color.r[i]!;
  const g = color.g[i]!;
  const b = color.b[i]!;
  const max = Math.max(r, g, b);
  return max ? (max - Math.min(r, g, b)) / max : 0;
}

function hueAt(color: ColorPlanes, i: number): number {
  const r = color.r[i]!;
  const g = color.g[i]!;
  const b = color.b[i]!;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (!d) return 0;
  let hue: number;
  if (max === r) hue = ((g - b) / d) % 6;
  else if (max === g) hue = (b - r) / d + 2;
  else hue = (r - g) / d + 4;
  hue *= 60;
  return hue < 0 ? hue + 360 : hue;
}

function circularDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))]!;
}

// The background of a screen or a photo of paper has a colour cast of its own;
// a fixed chroma cut would either keep pastel wall pixels or drop a pale series.
// Sample the surface away from ink and words and sit just above what the paper
// itself produces.
function chromaFloor(ink: Ink, color: ColorPlanes, rect: Rect, textRects: Rect[]): number {
  const samples: number[] = [];
  const step = Math.max(1, Math.round(Math.hypot(rect.w, rect.h) / 220));
  for (let y = Math.max(0, Math.floor(rect.y)); y < Math.min(ink.height, Math.ceil(rect.y + rect.h)); y += step) {
    for (let x = Math.max(0, Math.floor(rect.x)); x < Math.min(ink.width, Math.ceil(rect.x + rect.w)); x += step) {
      const i = y * ink.width + x;
      if (ink.mask?.data[i]) continue;
      if (textRects.some((t) => inRect(t, x, y, 2))) continue;
      samples.push(chromaAt(color, i));
    }
  }
  if (samples.length < 12) return 36;
  return Math.max(36, Math.min(80, percentile(samples, 0.98) + 8));
}

// A chart's series is one colour family (a purple line with blue dots, a cyan
// line on a dark screen). The page around it is another. Weight the hue of the
// long colourful strokes so a patterned background cannot drag the mask away.
function dominantHue(ink: Ink, color: ColorPlanes, rect: Rect, floor: number, textRects: Rect[]): number | null {
  const bins = new Float64Array(36);
  let total = 0;
  const diagonal = Math.hypot(ink.width, ink.height);
  const add = (x: number, y: number, weight: number) => {
    if (!inRect(rect, x, y, 2) || textRects.some((t) => inRect(t, x, y, 1))) return;
    const i = Math.round(y) * ink.width + Math.round(x);
    if (i < 0 || i >= color.r.length) return;
    if (chromaAt(color, i) < floor || saturationAt(color, i) < 0.18) return;
    const hue = hueAt(color, i);
    bins[Math.floor(hue / 10) % 36]! += weight;
    total += weight;
  };
  for (const stroke of ink.strokes) {
    let length = 0;
    for (let i = 1; i < stroke.points.length; i++) {
      length += Math.hypot(stroke.points[i]!.x - stroke.points[i - 1]!.x, stroke.points[i]!.y - stroke.points[i - 1]!.y);
    }
    if (length < diagonal * 0.05) continue;
    for (const p of stroke.points) add(p.x, p.y, Math.max(1, length / Math.max(1, stroke.points.length)));
  }
  if (total < 8) {
    // No long stroke survived (bars, or a line broken by markers): use every
    // colourful pixel inside the surface, which is still mostly series ink.
    for (let y = Math.max(0, Math.floor(rect.y)); y < Math.min(ink.height, Math.ceil(rect.y + rect.h)); y++) {
      for (let x = Math.max(0, Math.floor(rect.x)); x < Math.min(ink.width, Math.ceil(rect.x + rect.w)); x++) add(x, y, 1);
    }
  }
  let peak = -1;
  let peakWeight = 0;
  for (let b = 0; b < 36; b++) {
    const weight = bins[(b + 35) % 36]! * 0.5 + bins[b]! + bins[(b + 1) % 36]! * 0.5;
    if (weight > peakWeight) {
      peakWeight = weight;
      peak = b;
    }
  }
  if (peak < 0 || peakWeight <= 0) return null;
  // Weighted circular mean of the peak and its neighbours, so a bin boundary
  // does not put the allowed band halfway into the next colour.
  let sx = 0;
  let sy = 0;
  for (let d = -1; d <= 1; d++) {
    const b = (peak + d + 36) % 36;
    const angle = ((b + 0.5) * 10 * Math.PI) / 180;
    const weight = bins[b]!;
    sx += Math.cos(angle) * weight;
    sy += Math.sin(angle) * weight;
  }
  const hue = (Math.atan2(sy, sx) * 180) / Math.PI;
  return hue < 0 ? hue + 360 : hue;
}

function colorMask(ink: Ink, color: ColorPlanes, surface: Surface | undefined, textRects: Rect[], hue: number | null, floor: number): Mask {
  const w = ink.width;
  const h = ink.height;
  const data = new Uint8Array(w * h);
  const rect = surface && surface.confidence >= 0.45 ? surfaceInside(surface) : { x: 0, y: 0, w, h };
  const x0 = Math.max(0, Math.floor(rect.x));
  const x1 = Math.min(w, Math.ceil(rect.x + rect.w));
  const y0 = Math.max(0, Math.floor(rect.y));
  const y1 = Math.min(h, Math.ceil(rect.y + rect.h));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      if (textRects.some((t) => inRect(t, x, y, 1))) continue;
      if (chromaAt(color, i) < floor) continue;
      if (saturationAt(color, i) < 0.18) continue;
      if (hue !== null && circularDistance(hueAt(color, i), hue) > 45) continue;
      if (surface && chromeAt(surface, x, y)) continue;
      data[i] = 1;
    }
  }
  return { data, width: w, height: h };
}

function seriesColor(color: ColorPlanes, mask: Mask): [number, number, number] | undefined {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let i = 0; i < mask.data.length; i++) {
    if (!mask.data[i]) continue;
    rs.push(color.r[i]!);
    gs.push(color.g[i]!);
    bs.push(color.b[i]!);
  }
  return rs.length ? [median(rs), median(gs), median(bs)] : undefined;
}

// Marker discs drawn in a different colour from the line. Their centres are
// the data points, and snapping a corner to one undoes the bias a disc puts on
// a column's median at a peak.
type MarkerBlob = { center: Point; pixels: number[] };

function markerBlobs(mask: Mask, color: ColorPlanes, base: [number, number, number]): MarkerBlob[] {
  const data = new Uint8Array(mask.data.length);
  const limit2 = 70 * 70;
  // The base colour's hue, from a pixel that matches it closely.
  let baseHue = 0;
  let baseBest = Infinity;
  for (let i = 0; i < data.length; i++) {
    if (!mask.data[i]) continue;
    const dr = color.r[i]! - base[0];
    const dg = color.g[i]! - base[1];
    const db = color.b[i]! - base[2];
    const distance = dr * dr + dg * dg + db * db;
    if (distance < baseBest) {
      baseBest = distance;
      baseHue = hueAt(color, i);
    }
  }
  for (let i = 0; i < data.length; i++) {
    if (!mask.data[i]) continue;
    const dr = color.r[i]! - base[0];
    const dg = color.g[i]! - base[1];
    const db = color.b[i]! - base[2];
    // A differently coloured disc, not the blurred edge of the line itself:
    // antialiasing can bridge the two, and a hue gap keeps that bridge out.
    if (dr * dr + dg * dg + db * db > limit2 && circularDistance(hueAt(color, i), baseHue) > 25) data[i] = 1;
  }
  return components({ data, width: mask.width, height: mask.height })
    .filter((c) => {
      const w = c.x1 - c.x0 + 1;
      const h = c.y1 - c.y0 + 1;
      const fill = c.pixels.length / (w * h);
      return w >= 4 && h >= 4 && w <= 22 && h <= 22 && Math.abs(w - h) <= 7 && fill >= 0.25;
    })
    .map((c) => ({ center: { x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 }, pixels: c.pixels }));
}

// Filled columns are bars, not a line: a component tall for its width and// Filled columns are bars, not a line: a component tall for its width and
// mostly filled. Their tops are the data values; their common bottom is the
// baseline, which also recovers a missing zero tick on a chart whose axis is
// hidden behind the bars.
function barsFrom(mask: Mask, surface?: Surface): SeriesInfo | null {
  const found = components(mask)
    .filter((c) => {
      const w = c.x1 - c.x0 + 1;
      const h = c.y1 - c.y0 + 1;
      const fill = c.pixels.length / (w * h);
      return w >= 4 && h >= 1.5 * w && fill >= 0.35 && c.pixels.length >= 60;
    })
    .sort((a, b) => a.x0 - b.x0);
  if (found.length < 3) return null;
  const widths = found.map((c) => c.x1 - c.x0 + 1);
  const heights = found.map((c) => c.y1 - c.y0 + 1);
  const width = median(widths);
  const height = median(heights);
  if (height < (surface ? surface.rect.h : mask.height) * 0.04) return null;
  if (widths.some((w) => Math.abs(w - width) > Math.max(4, width * 0.45))) return null;
  const bottoms = found.map((c) => c.y1);
  const baseline = median(bottoms);
  if (bottoms.some((b) => Math.abs(b - baseline) > Math.max(5, height * 0.12))) return null;
  return {
    kind: "bars",
    points: found.map((c) => ({ x: (c.x0 + c.x1) / 2, y: c.y0 })),
    bars: found.map((c) => ({ x: c.x0, y: c.y0, w: c.x1 - c.x0 + 1, h: c.y1 - c.y0 + 1 })),
    baseline,
  };
}

// One y per column: the median follows the stroke through marker discs (they
// are symmetric about the line) and ignores antialiasing above and below it.
function centerline(mask: Mask): Point[] {
  const { width: w, height: h, data } = mask;
  let x0 = w;
  let x1 = -1;
  let y0 = h;
  let y1 = -1;
  for (let i = 0; i < data.length; i++) {
    if (!data[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (x1 - x0 < 12 || y1 - y0 < 6) return [];
  const raw: Point[] = [];
  for (let x = x0; x <= x1; x++) {
    const ys: number[] = [];
    for (let y = y0; y <= y1; y++) if (data[y * w + x]) ys.push(y);
    if (!ys.length) continue;
    ys.sort((a, b) => a - b);
    raw.push({ x, y: ys[ys.length >> 1]! });
  }
  if (raw.length < 4) return [];
  // A 3-wide median removes one-pixel spikes without moving corners.
  return raw.map((p, i) => {
    const a = raw[Math.max(0, i - 1)]!;
    const b = raw[Math.min(raw.length - 1, i + 1)]!;
    return { x: p.x, y: median([a.y, p.y, b.y]) };
  });
}

export function findSeries(ink: Ink, options: { color?: ColorPlanes; surface?: Surface; textRects?: Rect[] } = {}): SeriesInfo | null {
  const surface = options.surface ?? ink.surface;
  const color = options.color;
  const textRects = options.textRects ?? [];
  if (!color || color.width !== ink.width || color.height !== ink.height) return achromaticSeries(ink, surface);
  const rect = surface && surface.confidence >= 0.45 ? surfaceInside(surface) : { x: 0, y: 0, w: ink.width, h: ink.height };
  const floor = chromaFloor(ink, color, rect, textRects);
  const hue = dominantHue(ink, color, rect, floor, textRects);
  const mask = colorMask(ink, color, surface, textRects, hue, floor);
  const base = seriesColor(color, mask);
  const bars = barsFrom(mask, surface);
  if (bars) return { ...bars, color: base };
  // A corner that sits on a marker disc belongs at the disc's centre, not at
  // the biased column median a few pixels inside it. Markers can be a second
  // colour family (blue dots on a purple line): find them outside the hue
  // band, then put their pixels back so the line is not left with gaps.
  let markers: Point[] = [];
  if (base) {
    const blobs = markerBlobs(colorMask(ink, color, surface, textRects, null, floor), color, base);
    for (const blob of blobs) for (const i of blob.pixels) mask.data[i] = 1;
    markers = blobs.map((b) => b.center);
  }
  const center = centerline(mask);
  if (center.length < 4) return achromaticSeries(ink, surface);
  const epsilon = Math.hypot(ink.width, ink.height) * 0.008;
  let points = simplifyPolyline(center, epsilon);
  {
    const reach = Math.max(4, Math.hypot(ink.width, ink.height) * 0.012);
    if (markers.length) {
      points = points.map((p) => {
        let best: Point | null = null;
        let bestDistance = reach;
        for (const m of markers) {
          const distance = Math.hypot(m.x - p.x, m.y - p.y);
          if (distance < bestDistance) {
            bestDistance = distance;
            best = m;
          }
        }
        return best ? { x: Math.round(best.x), y: Math.round(best.y) } : p;
      });
    }
  }
  // A series that runs into the edge of the readable surface is clipped, not
  // finished: its last point would be an invented endpoint, so leave it out.
  let clipped = false;
  if (points.length > 3 && surface && surface.confidence >= 0.45) {
    const rect = surfaceInside(surface);
    const edge = Math.max(2, rect.w * 0.004);
    const first = points[0]!;
    const last = points[points.length - 1]!;
    if (last.x >= rect.x + rect.w - 2 - edge) {
      points = points.slice(0, -1);
      clipped = true;
    }
    if (first.x <= rect.x + 2 + edge) {
      points = points.slice(1);
      clipped = true;
    }
  }
  if (points.length < 2) return achromaticSeries(ink, surface);
  return { kind: "line", points, color: seriesColor(color, mask), ...(clipped ? { clipped } : {}) };
}

// Distinguishes a dashed neutral gridline from a series stroke: the gridline
// is thin, grey (low chroma), interrupted by regular gaps, and travels with
// the axes. Used by the renderer and by tests; findSeries itself relies on
// colour first and only falls back to stroke length.
export function isGridStroke(points: Point[], color?: ColorPlanes, width = 0): boolean {
  if (!points.length) return true;
  if (points.length < 4) return true;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const axisAligned = spanX < 3 || spanY < 3;
  if (!axisAligned) return false;
  if (color) {
    const rs: number[] = [];
    const gs: number[] = [];
    const bs: number[] = [];
    for (const p of points) {
      const i = Math.round(p.y) * color.width + Math.round(p.x);
      if (i < 0 || i >= color.r.length) continue;
      rs.push(color.r[i]!);
      gs.push(color.g[i]!);
      bs.push(color.b[i]!);
    }
    if (rs.length >= 3) {
      const r = median(rs);
      const g = median(gs);
      const b = median(bs);
      if (Math.max(r, g, b) - Math.min(r, g, b) > 26) return false;
    }
  }
  return width <= 3;
}
