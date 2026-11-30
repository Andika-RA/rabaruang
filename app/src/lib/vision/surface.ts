// Stage 1: where the readable surface is, and what kind it is.
// The camera aims at a screen, a sheet of paper, or a whiteboard; each has a
// different background polarity and its own chrome. Finding the rectangle
// first keeps bezels, browser tabs, and keyboards out of the ink pass.

import type { Gray, Rect } from "./ink";

export type SurfaceKind = "screen" | "paper" | "whiteboard" | "unknown";

export type SurfacePoint = { x: number; y: number };

export type Surface = {
  rect: Rect;
  kind: SurfaceKind;
  // How sure we are that this rectangle is the readable surface (0..1).
  confidence: number;
  // The surface's own tone (median of its interior), for polarity.
  tone: number;
  dark: boolean;
  // UI strips inside the surface (browser bars, tabs, taskbar, keys) that are
  // not writing and must never become ink.
  chrome: Rect[];
  // The four corners clockwise from the top left. A photographed screen is
  // rarely level, and an axis-aligned rect around a tilted quad would readmit
  // the bezel as a long horizontal stroke; consumers use these when present.
  quad?: [SurfacePoint, SurfacePoint, SurfacePoint, SurfacePoint];
};

// Borders are found as lines rather than rows: a phone held a few degrees off
// level still has one straight top edge, but it crosses several rows.
const MAX_TILT = 0.11;
const TILT_STEP = 0.01;

type BorderLine = { slope: number; centre: number; strength: number };
type Quad = [SurfacePoint, SurfacePoint, SurfacePoint, SurfacePoint];

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[sorted.length >> 1]!;
}

function edgeLineVotes(gray: Gray, horizontal: boolean): BorderLine[] {
  const { data, width: w, height: h } = gray;
  const along = horizontal ? w : h;
  const across = horizontal ? h : w;
  const shift = Math.ceil(MAX_TILT * along) + 2;
  const bins = across + shift * 2;
  const slopes: number[] = [];
  for (let s = -MAX_TILT; s <= MAX_TILT + 1e-9; s += TILT_STEP) slopes.push(Math.round(s * 100) / 100);
  const half = along / 2;
  const votes = new Float32Array(bins);
  const found: BorderLine[] = [];
  const minVotes = along * (horizontal ? 0.22 : 0.16);
  for (const slope of slopes) {
    votes.fill(0);
    if (horizontal) {
      for (let y = 1; y < h; y++) {
        const row = y * w;
        const prev = row - w;
        for (let x = 0; x < w; x++) {
          const step = data[row + x]! - data[prev + x]!;
          if (step > 10 || step < -10) {
            const bin = Math.round(y - slope * (x - half)) + shift;
            if (bin >= 0 && bin < bins) votes[bin]! += 1;
          }
        }
      }
    } else {
      for (let x = 1; x < w; x++) {
        for (let y = 0; y < h; y++) {
          const step = data[y * w + x]! - data[y * w + x - 1]!;
          if (step > 10 || step < -10) {
            const bin = Math.round(x - slope * (y - half)) + shift;
            if (bin >= 0 && bin < bins) votes[bin]! += 1;
          }
        }
      }
    }
    // The raw peak, not a mean: a two-pixel bezel splits its support between
    // two adjacent bins, and averaging would dilute each below the threshold.
    // The local-maximum test keeps one noisy row from spawning many lines.
    for (let b = 1; b < bins - 1; b++) {
      const score = votes[b]!;
      if (score < minVotes) continue;
      if (score < votes[b - 1]! || score < votes[b + 1]!) continue;
      found.push({ slope, centre: b - shift, strength: score / along });
    }
  }
  found.sort((a, b) => b.strength - a.strength || a.centre - b.centre);
  const kept: BorderLine[] = [];
  for (const line of found) {
    if (kept.some((k) => Math.abs(k.centre - line.centre) < 6 && Math.abs(k.slope - line.slope) < 0.02)) continue;
    kept.push(line);
    if (kept.length >= 10) break;
  }
  // Pair the borders by position, not by strength: a strong bottom border
  // may be found before a weak top one.
  return kept.sort((a, b) => a.centre - b.centre);
}

// The corner where a (near) horizontal border meets a (near) vertical one.
function corner(horizontal: BorderLine, vertical: BorderLine, w: number, h: number): SurfacePoint | null {
  const denom = 1 - vertical.slope * horizontal.slope;
  if (Math.abs(denom) < 0.2) return null;
  const x = (vertical.centre - vertical.slope * horizontal.slope * (w / 2) + vertical.slope * (horizontal.centre - h / 2)) / denom;
  const y = horizontal.centre + horizontal.slope * (x - w / 2);
  return { x, y };
}

function quadArea(quad: Quad): number {
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i]!;
    const b = quad[(i + 1) % 4]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

function quadBounds(quad: Quad): Rect {
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

// A 3x3 mean, so one noisy pixel or a moire fringe cannot fake a border.
function mean3(gray: Gray, x: number, y: number): number {
  const { data, width: w, height: h } = gray;
  if (x < 0 || y < 0 || x >= w || y >= h) return Number.NaN;
  let sum = 0;
  let n = 0;
  for (let dy = -1; dy <= 1; dy++) {
    const yy = y + dy;
    if (yy < 0 || yy >= h) continue;
    for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx;
      if (xx < 0 || xx >= w) continue;
      sum += data[yy * w + xx]!;
      n++;
    }
  }
  return n ? sum / n : 0;
}

// How clearly each edge is an edge: the strongest step across it, using a few
// pixels on each side so a thin bezel counts as the surface's edge. Each side
// is scored separately: a shadowed patch of paper can have two real edges and
// two chart axes, while a surface is bounded on at least three sides.
function quadBorderScore(gray: Gray, quad: Quad): { score: number; edges: number[]; hard: number[]; tone: number } {
  const totals = [0, 0, 0, 0];
  const counts = [0, 0, 0, 0];
  const hard = [0, 0, 0, 0];
  const tones = [0, 0, 0, 0];
  for (let e = 0; e < 4; e++) {
    const a = quad[e]!;
    const b = quad[(e + 1) % 4]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    for (let k = 0; k < 24; k++) {
      const t = 0.04 + (k / 23) * 0.92;
      const ix = a.x + dx * t;
      const iy = a.y + dy * t;
      let inside = 0;
      let outside = 0;
      let n = 0;
      // Sample past a thin axis stroke: a chart line is dark on both sides and
      // must not read as a surface border, while a real edge separates two
      // differently toned regions at every distance.
      for (let d = 4; d <= 8; d += 2) {
        const p = mean3(gray, Math.round(ix + nx * d), Math.round(iy + ny * d));
        const q = mean3(gray, Math.round(ix - nx * d), Math.round(iy - ny * d));
        if (!Number.isFinite(p) || !Number.isFinite(q)) continue;
        inside += p;
        outside += q;
        n++;
      }
      if (!n) continue;
      const base = (inside + outside) / (2 * n);
      const far = Math.abs(inside / n - outside / n);
      const near = Math.abs(
        mean3(gray, Math.round(ix + nx * 2), Math.round(iy + ny * 2)) - mean3(gray, Math.round(ix - nx * 2), Math.round(iy - ny * 2)),
      );
      // A shadow edge fades over a dozen pixels: its tone changes near the
      // candidate line but only by a fraction of the full step. A paper or screen
      // edge has already made the whole step two pixels out.
      const sharp = far > 1 ? clamp((near / far - 0.15) / 0.55, 0, 1) : 0;
      const tone = clamp(far / 70, 0, 1) * sharp;
      // Card and page borders are often a thin line between two similarly lit
      // regions, not a tone step. A shadow edge is not a line: it has no local
      // dip, only a gradual change, so this never rescues it. Compare the tone
      // on the line with the tone a few pixels to either side.
      let middle = 0;
      for (let d = -1; d <= 1; d++) {
        const value = mean3(gray, Math.round(ix + nx * d), Math.round(iy + ny * d));
        middle = Math.max(middle, Math.abs(value - base));
      }
      const sides = Math.max(
        Math.abs(mean3(gray, Math.round(ix + nx * 4), Math.round(iy + ny * 4)) - base),
        Math.abs(mean3(gray, Math.round(ix - nx * 4), Math.round(iy - ny * 4)) - base),
      );
      const line = middle > sides * 1.2 + 3 ? clamp((middle - sides - 3) / 22, 0, 1) : 0;
      totals[e]! += Math.max(tone, line);
      tones[e]! += tone;
      if (sharp > 0.66 || line > 0.4) hard[e]! += 1;
      counts[e]! += 1;
    }
  }
  const edges = totals.map((total, e) => (counts[e] ? total / counts[e]! : 0));
  const firm = hard.map((n, e) => (counts[e] ? n / counts[e]! : 0));
  const tone = tones.reduce((sum, total, e) => sum + (counts[e] ? total / counts[e]! : 0), 0) / 4;
  return { score: edges.reduce((sum, v) => sum + v, 0) / 4, edges, hard: firm, tone };
}
function interiorStats(gray: Gray, rect: Rect): { tone: number; flatness: number } {
  const { data, width: w } = gray;
  const inset = Math.max(3, Math.round(Math.min(rect.w, rect.h) * 0.02));
  const x0 = Math.max(0, Math.floor(rect.x + inset));
  const x1 = Math.min(w - 1, Math.ceil(rect.x + rect.w - inset));
  const y0 = Math.max(0, Math.floor(rect.y + inset));
  const y1 = Math.min(gray.height - 1, Math.ceil(rect.y + rect.h - inset));
  const samples: number[] = [];
  const cols = 36;
  const rows = 36;
  for (let j = 0; j < rows; j++) {
    const y = Math.round(y0 + ((y1 - y0) * j) / Math.max(1, rows - 1));
    for (let i = 0; i < cols; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / Math.max(1, cols - 1));
      samples.push(data[y * w + x]!);
    }
  }
  const tone = median(samples);
  let flat = 0;
  for (const v of samples) if (Math.abs(v - tone) <= 42) flat++;
  return { tone, flatness: samples.length ? flat / samples.length : 0 };
}

// Edge pixels inside the image, with a prefix sum so containment is O(1).
function edgeIntegral(gray: Gray): { integral: Uint32Array; total: number; width: number } {
  const { data, width: w, height: h } = gray;
  const integral = new Uint32Array((w + 1) * (h + 1));
  for (let y = 1; y < h - 1; y++) {
    let row = 0;
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = data[i]!;
      const edge =
        Math.abs(v - data[i - 1]!) > 10 || Math.abs(v - data[i + 1]!) > 10 || Math.abs(v - data[i - w]!) > 10 || Math.abs(v - data[i + w]!) > 10
          ? 1
          : 0;
      row += edge;
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1]! + row;
    }
  }
  const total = integral[w * (w + 1) + w]!;
  return { integral, total, width: w };
}

function insideEdges(int: { integral: Uint32Array; total: number; width: number }, rect: Rect): number {
  const w1 = int.width + 1;
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(int.width, Math.ceil(rect.x + rect.w));
  const y1 = Math.min(int.integral.length / w1 - 1, Math.ceil(rect.y + rect.h));
  const sum =
    int.integral[y1 * w1 + x1]! - int.integral[y0 * w1 + x1]! - int.integral[y1 * w1 + x0]! + int.integral[y0 * w1 + x0]!;
  return int.total ? sum / int.total : 0;
}

// The UI strips at the top/bottom of a screen: a row of tabs, a URL bar, a
// keycap row. Each strip is boxed, so at least two of its rows carry a long,
// continuous horizontal border. A title line has none; a chart axis has one
// solid row but nothing to pair it with. Edge support may sit one row off a
// level border, so each row looks at its neighbours too; that keeps a tilted
// tab strip boxed instead of smearing it into unboxed rows.
function chromeBands(gray: Gray, rect: Rect, surfaceTone: number): Rect[] {
  const { data, width: w } = gray;
  const boxedRows: number[] = [];
  const x0 = Math.max(1, Math.floor(rect.x + 2));
  const x1 = Math.min(w - 2, Math.ceil(rect.x + rect.w - 2));
  const y0 = Math.max(1, Math.floor(rect.y + 1));
  const y1 = Math.min(gray.height - 2, Math.ceil(rect.y + rect.h - 1));
  const boxed = Math.max(12, Math.round((x1 - x0) * 0.06));
  for (let y = y0; y <= y1; y++) {
    let run = 0;
    let longest = 0;
    for (let x = x0; x <= x1; x++) {
      const i = y * w + x;
      const up = Math.abs(data[i]! - data[i - w]!) > 18;
      const down = y + 1 < gray.height && Math.abs(data[i + w]! - data[i]!) > 18;
      if (up || down) {
        run++;
        if (run > longest) longest = run;
      } else run = 0;
    }
    if (longest >= boxed) boxedRows.push(y);
  }
  const maxSpan = rect.h * 0.28;
  const bands: Rect[] = [];
  let group: number[] = [];
  const flush = () => {
    if (group.length >= 2 && group.at(-1)! - group[0]! >= 4) {
      const top = group[0]!;
      const bottom = group.at(-1)!;
      const pad = Math.max(3, Math.round(rect.h * 0.025));
      bands.push({
        x: rect.x,
        y: Math.max(rect.y, top - pad),
        w: rect.w,
        h: Math.min(rect.y + rect.h, bottom + pad) - Math.max(rect.y, top - pad),
      });
    }
    group = [];
  };
  for (const y of boxedRows) {
    const prev = group.at(-1);
    if (prev !== undefined && (y - prev > Math.max(6, rect.h * 0.1) || y - group[0]! > maxSpan)) flush();
    group.push(y);
  }
  flush();
  // Chrome lives at the top or the bottom of a screen, never in the middle.
  // A single axis line also makes boxed edge rows; a real toolbar has several
  // rows of them, so a band thinner than a tenth of the surface is not chrome.
  return bands.filter((band) => {
    if (band.h < Math.max(10, rect.h * 0.1)) return false;
    const above = band.y + band.h / 2 - rect.y;
    const below = rect.y + rect.h - (band.y + band.h / 2);
    if (!(above < rect.h * 0.3 || below < rect.h * 0.22)) return false;
    // Chart gridlines are boxed rows too. A chrome strip has its own tone; a
    // run of gridlines leaves the surface tone between its lines. A white tab
    // bar can match the page, but only at the very top of a screen.
    const bandTone = interiorStats(gray, band).tone;
    return Math.abs(bandTone - surfaceTone) >= 8 || above < rect.h * 0.12;
  });
}

function unionRect(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

// Finds the readable surface. Candidates come from long border lines (any
// slope, so a keystoned photo still gets one straight top edge); each is
// scored on how clean its border is, how flat it is inside, how much of the
// picture's edge-work it contains, and how much of the frame it fills.
export function findSurface(gray: Gray): Surface {
  const { width: w, height: h } = gray;
  const horizontal = edgeLineVotes(gray, true);
  const vertical = edgeLineVotes(gray, false);
  const int = edgeIntegral(gray);
  let best: { rect: Rect; quad: Quad; score: number; tone: number } | null = null;
  for (let i = 0; i < vertical.length; i++) {
    for (let j = i + 1; j < vertical.length; j++) {
      const left = vertical[i]!;
      const right = vertical[j]!;
      if (right.centre - left.centre < w * 0.35) continue;
      for (let k = 0; k < horizontal.length; k++) {
        for (let l = k + 1; l < horizontal.length; l++) {
          const top = horizontal[k]!;
          const bottom = horizontal[l]!;
          if (bottom.centre - top.centre < h * 0.25) continue;
          const tl = corner(top, left, w, h);
          const tr = corner(top, right, w, h);
          const br = corner(bottom, right, w, h);
          const bl = corner(bottom, left, w, h);
          if (!tl || !tr || !br || !bl) continue;
          if ([tl, tr, br, bl].some((p) => p.x < -1 || p.x > w + 1 || p.y < -1 || p.y > h + 1)) continue;
          const quad: Quad = [tl, tr, br, bl];
          const rect = quadBounds(quad);
          if (rect.w < w * 0.35 || rect.h < h * 0.25) continue;
          const area = quadArea(quad) / (w * h);
          if (area < (rect.w * rect.h) / (w * h) * 0.85) continue;
          // A drawn box is not the page it sits on. The readable surface is a
          // large part of the frame, not a small rectangle inside it.
          if (area < 0.3) continue;
          const borderInfo = quadBorderScore(gray, quad);
          // A flat, well-placed rectangle is not a surface unless most of its
          // sides are firmly bounded; a shadowed patch of paper can be bounded
          // by two chart axes and two soft shadow gradients.
          if (borderInfo.hard.filter((value) => value >= 0.5).length < 3) continue;
          const border = borderInfo.score;
          const { tone, flatness } = interiorStats(gray, rect);
          const containment = insideEdges(int, rect);
          const score = 0.3 * border + 0.2 * flatness + 0.25 * containment + 0.25 * area;
          if (!best || score > best.score + 1e-6) best = { rect, quad, score, tone };
        }
      }
    }
  }
  const rect = best?.rect ?? { x: 0, y: 0, w, h };
  const tone = best?.tone ?? median(Array.from(gray.data).filter((_, i) => i % 7 === 0));
  const dark = tone < 110;
  const confidence = best ? clamp(0.15 + best.score * 0.95, 0, 1) : 0;
  // The frame-wide fallback is a guess, not a surface: it must never suppress
  // chrome or crop ink. Only a real find may carry chrome bands.
  let chrome: Rect[] = [];
  if (best && confidence >= 0.45) {
    chrome = chromeBands(gray, rect, tone);
    // A tab strip and the URL row below it are one chrome region.
    if (chrome.length > 1) {
      const sorted = chrome.slice().sort((a, b) => a.y - b.y);
      const merged: Rect[] = [];
      for (const band of sorted) {
        const last = merged.at(-1);
        if (last && band.y - (last.y + last.h) <= rect.h * 0.03) merged[merged.length - 1] = unionRect(last, band);
        else merged.push(band);
      }
      chrome = merged;
    }
  }
  let kind: SurfaceKind = "unknown";
  if (best && best.score >= 0.42) {
    if (dark || chrome.length) kind = "screen";
    else kind = quadBorderScore(gray, best.quad).tone >= 0.55 ? "whiteboard" : "paper";
  }
  return { rect, kind, confidence, tone, dark, chrome, ...(best ? { quad: best.quad } : {}) };
}

// A rectangle inset by a few pixels: the bezel itself is not writing.
export function surfaceInside(surface: Surface): Rect {
  const inset = Math.max(2, Math.round(Math.hypot(surface.rect.w, surface.rect.h) * 0.005));
  return {
    x: surface.rect.x + inset,
    y: surface.rect.y + inset,
    w: Math.max(1, surface.rect.w - inset * 2),
    h: Math.max(1, surface.rect.h - inset * 2),
  };
}

// Fills a mask with the surface polygon shrunk by the same few pixels the
// rect path uses. Scaling about the centroid removes a tilted bezel line the
// axis-aligned bounding rect would otherwise leave inside at its corners.
export function fillSurfaceInside(quad: Quad, rect: Rect, width: number, height: number, data: Uint8Array): void {
  const inset = Math.max(2, Math.round(Math.hypot(rect.w, rect.h) * 0.005));
  const cx = (quad[0].x + quad[1].x + quad[2].x + quad[3].x) / 4;
  const cy = (quad[0].y + quad[1].y + quad[2].y + quad[3].y) / 4;
  const sx = Math.max(0.01, (rect.w - inset * 2) / Math.max(1, rect.w));
  const sy = Math.max(0.01, (rect.h - inset * 2) / Math.max(1, rect.h));
  const inner = quad.map((p) => ({ x: cx + (p.x - cx) * sx, y: cy + (p.y - cy) * sy })) as Quad;
  const minY = Math.max(0, Math.floor(Math.min(...inner.map((p) => p.y))));
  const maxY = Math.min(height - 1, Math.ceil(Math.max(...inner.map((p) => p.y))));
  const xs: number[] = [];
  for (let y = minY; y <= maxY; y++) {
    xs.length = 0;
    for (let e = 0; e < 4; e++) {
      const a = inner[e]!;
      const b = inner[(e + 1) % 4]!;
      if (a.y === b.y) continue;
      const t = (y - a.y) / (b.y - a.y);
      if (t < 0 || t > 1) continue;
      xs.push(a.x + (b.x - a.x) * t);
    }
    if (xs.length < 2) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(...xs)));
    const x1 = Math.min(width, Math.floor(Math.max(...xs)) + 1);
    if (x1 > x0) data.fill(1, y * width + x0, y * width + x1);
  }
}

export function insideSurface(surface: Surface, p: { x: number; y: number }): boolean {
  const r = surface.rect;
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

export function chromeAt(surface: Surface, x: number, y: number): boolean {
  // A guessed frame-wide rect has no chrome semantics.
  if (surface.confidence < 0.45) return false;
  return surface.chrome.some((r) => x >= r.x - 2 && x <= r.x + r.w + 2 && y >= r.y - 2 && y <= r.y + r.h + 2);
}
