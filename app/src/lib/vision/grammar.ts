// Stage 2: what the words on a board mean. Rows of OCR text are grouped at
// the height of the writing, then the chrome that surrounds a chart is vetoed
// (browser tabs, URLs, keyboards, laptop bezels) before any of it can become a
// tick, a category, or a label. Ticks are only accepted when their values form
// a monotonic arithmetic sequence at even spacing, so a misread digit cannot
// invent a scale.

import type { Ink, Mask, Rect, Segment } from "./ink";
import { chromeAt, insideSurface, surfaceInside, type Surface } from "./surface";
import type { SeriesInfo } from "./series";
import type { Text } from "./scene";

export type Slot = { label: string; x: number; y: number; rect?: Rect; inferred?: boolean };
export type Tick = { value: number; y: number; text?: Text; recovered?: boolean };

export type Grammar = {
  mode: "chart" | "geometry" | "flowchart" | "formula" | "unknown";
  kept: Text[];
  vetoed: { text: Text; reason: string }[];
  xSlots: Slot[];
  yTicks: Tick[];
  // Where the tick column ends and the axis itself starts, in ink pixels.
  axisX: number;
  tickStep: number;
  // A readable surface was found and used for vetoes.
  bounded: boolean;
};

const NUM = /^-?\d+(?:[.,]\d+)?$/;
const URL_RE = /(\.com|\.org|\.net|\.id|\.io|https?:|www\.|hackathon)/i;
const FORMULA_RE = /[a-zA-Z]\s*=\s*[^=]{1,24}/;

const KEYCAPS = new Set([
  "esc", "ese", "@", "#", "$", "%", "prt sc", "prt scr", "backspace", "backspaee", "insert",
  "delete", "home", "end", "page up", "page down", "caps lock", "shift", "ctrl", "alt",
  "enter", "fn", "tab", "6", "7", "8", "9", "0", "↑", "↓", "←", "→",
]);

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

// OCR often returns a short day in lower case. The chart speaks labels, so
// give the known sequences one consistent title case.
function canonicalCategory(text: string): string {
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();
  const known = DAYS.includes(lower) || MONTHS.includes(lower);
  return known ? lower[0]!.toUpperCase() + lower.slice(1) : trimmed;
}

function centre(rect: Rect) {
  return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[sorted.length >> 1]!;
}

function parseNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!NUM.test(trimmed)) return null;
  const value = Number(trimmed.replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

type Row = { texts: Text[]; y: number; h: number; keycaps: number; urls: number };

function rowsOf(texts: Text[], tolerance: number): Row[] {
  const sorted = [...texts].sort((a, b) => centre(a.rect).y - centre(b.rect).y);
  const rows: Row[] = [];
  for (const text of sorted) {
    const c = centre(text.rect);
    const row = rows.find((r) => Math.abs(c.y - r.y) <= tolerance);
    if (row) {
      row.texts.push(text);
      row.y = (row.y * (row.texts.length - 1) + c.y) / row.texts.length;
      row.h = Math.max(row.h, text.rect.h);
    } else {
      rows.push({ texts: [text], y: c.y, h: text.rect.h, keycaps: 0, urls: 0 });
    }
  }
  for (const row of rows) {
    row.keycaps = row.texts.filter((t) => KEYCAPS.has(t.text.trim().toLowerCase())).length;
    row.urls = row.texts.filter((t) => URL_RE.test(t.text.trim())).length;
  }
  return rows;
}

function isShortLabel(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length > 0 && trimmed.length <= 6 && !URL_RE.test(trimmed);
}

function labelCase(sample: string, value: string): string {
  if (sample === sample.toUpperCase() && sample.length <= 2) return value.toUpperCase();
  return value[0]!.toUpperCase() + value.slice(1);
}

// Category labels can sit one slot beyond the OCR: a clipped chart loses the
// first label, so a consecutive day/month sequence is completed from the
// pitch when a series vertex sits exactly where the missing label belongs.
function completeSlots(slots: Slot[], surface: Surface | undefined, series: SeriesInfo | null): Slot[] {
  if (slots.length < 3) return slots;
  const lower = slots.map((s) => s.label.trim().toLowerCase());
  const sequence = DAYS.some((d) => d === lower[0]) ? DAYS : MONTHS.some((m) => m === lower[0]) ? MONTHS : null;
  if (!sequence) return slots;
  const indexes = lower.map((l) => sequence.indexOf(l));
  if (indexes.some((i) => i < 0)) return slots;
  const pitch = median(slots.slice(1).map((s, i) => s.x - slots[i]!.x));
  if (!(pitch > 4)) return slots;
  const rect = surface && surface.confidence >= 0.45 ? surfaceInside(surface) : { x: 0, y: 0, w: Infinity, h: Infinity };
  const hasPoint = (x: number) => (series?.points ?? []).some((p) => Math.abs(p.x - x) <= Math.max(6, pitch * 0.45));
  const add = (label: string, x: number, y: number): Slot => ({ label, x, y, inferred: true });
  const out = [...slots];
  const first = slots[0]!;
  const last = slots[slots.length - 1]!;
  const before = indexes[0]! - 1;
  const after = indexes[indexes.length - 1]! + 1;
  if (before >= 0) {
    const x = first.x - pitch;
    if (x >= rect.x && x <= rect.x + rect.w && hasPoint(x)) out.unshift(add(labelCase(first.label, sequence[before]!), x, first.y));
  }
  if (after < sequence.length) {
    const x = last.x + pitch;
    if (x >= rect.x && x <= rect.x + rect.w && hasPoint(x)) out.push(add(labelCase(last.label, sequence[after]!), x, last.y));
  }
  // A gap inside the sequence (Mon, Wed) is filled halfway between the two.
  for (let i = 1; i < out.length; i++) {
    const a = out[i - 1]!;
    const b = out[i]!;
    const ia = sequence.indexOf(a.label.trim().toLowerCase());
    const ib = sequence.indexOf(b.label.trim().toLowerCase());
    if (ia < 0 || ib < 0 || ib - ia !== 2) continue;
    const x = (a.x + b.x) / 2;
    if (hasPoint(x)) out.splice(i, 0, add(labelCase(a.label, sequence[ia + 1]!), x, (a.y + b.y) / 2));
  }
  return out;
}

function findSlots(kept: Text[], surface: Surface | undefined, series: SeriesInfo | null, rows: Row[], medianHeight: number): Slot[] {
  const rect = surface && surface.confidence >= 0.45 ? surfaceInside(surface) : null;
  const candidates: Slot[][] = [];
  for (const row of rows) {
    if (row.texts.length < 3) continue;
    if (!row.texts.every((t) => isShortLabel(t.text) && !/^-?\d+(?:[.,]\d+)?$/.test(t.text.trim()))) continue;
    if (row.y < (rect ? rect.y + rect.h * 0.55 : 0)) continue;
    const slots = row.texts
      .map((t) => ({ label: canonicalCategory(t.text), x: centre(t.rect).x, y: centre(t.rect).y, rect: t.rect }))
      .sort((a, b) => a.x - b.x);
    const heights = row.texts.map((t) => t.rect.h);
    if (Math.max(...heights) > Math.min(...heights) * 1.8) continue;
    const gaps = slots.slice(1).map((s, i) => s.x - slots[i]!.x);
    const pitch = median(gaps);
    if (!(pitch > medianHeight * 0.9)) continue;
    if (gaps.some((g) => Math.abs(g - pitch) > Math.max(4, pitch * 0.3))) continue;
    if (slots[slots.length - 1]!.x - slots[0]!.x < (rect ? rect.w * 0.18 : 40)) continue;
    candidates.push(slots);
  }
  if (!candidates.length) return [];
  // The widest evenly spaced row is the category axis.
  candidates.sort((a, b) => b.length - a.length || b[b.length - 1]!.x - b[0]!.x - (a[a.length - 1]!.x - a[0]!.x));
  return completeSlots(candidates[0]!, surface, series);
}

type Candidate = { value: number; y: number; text?: Text; h: number; recovered?: boolean; changes?: number };

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

type Sequence = { step: number; slope: number; intercept: number; residual: number; changes: number; score: number };

function validate(candidates: Candidate[]): Sequence | null {
  if (candidates.length < 2) return null;
  const ordered = [...candidates].sort((a, b) => a.y - b.y);
  const values = ordered.map((c) => c.value);
  const ys = ordered.map((c) => c.y);
  const heights = ordered.map((c) => c.h);
  const height = median(heights);
  const decimals = Math.max(...values.map((v) => {
    const text = String(v);
    return text.includes(".") ? text.split(".")[1]!.length : 0;
  }));
  const scale = 10 ** Math.min(3, decimals);
  const ints = values.map((v) => Math.round(v * scale));
  const diffs: number[] = [];
  for (let i = 1; i < ints.length; i++) diffs.push(ints[i]! - ints[i - 1]!);
  if (diffs.some((d) => d === 0)) return null;
  if (!diffs.every((d) => Math.sign(d) === Math.sign(diffs[0]!))) return null;
  let g = Math.abs(diffs[0]!);
  for (const d of diffs) g = gcd(g, d);
  if (!g) return null;
  const step = g / scale;
  const base = values[0]!;
  if (values.some((v) => Math.abs((v - base) / step - Math.round((v - base) / step)) > 0.01)) return null;
  // Even vertical spacing proportional to the value difference: a misread
  // digit breaks this even when the values still look monotonic.
  const meanV = values.reduce((s, v) => s + v, 0) / values.length;
  const meanY = ys.reduce((s, y) => s + y, 0) / ys.length;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < values.length; i++) {
    const dv = values[i]! - meanV;
    sxx += dv * dv;
    sxy += dv * (ys[i]! - meanY);
  }
  if (sxx < 1e-9) return null;
  const slope = sxy / sxx;
  const intercept = meanY - slope * meanV;
  let residual = 0;
  for (let i = 0; i < values.length; i++) residual = Math.max(residual, Math.abs(ys[i]! - (slope * values[i]! + intercept)));
  if (residual > Math.max(3.5, height * 0.45)) return null;
  for (let i = 1; i < ys.length; i++) if (Math.abs(ys[i]! - ys[i - 1]!) < height * 0.5) return null;
  const changes = candidates.reduce((s, c) => s + (c.changes ?? 0), 0);
  const nice = [1, 2, 5, 10, 20, 25, 50, 100].includes(Math.round(step)) ? 5 : 0;
  const score = candidates.length * 10 + nice - residual * 0.2 - changes * 3;
  return { step, slope, intercept, residual, changes, score };
}

const CONFUSIONS: Record<string, string[]> = {
  "0": ["9", "6", "8"],
  "1": ["7", "4"],
  "2": ["7", "3"],
  "3": ["8", "9"],
  "4": ["9", "1"],
  "5": ["6", "8"],
  "6": ["8", "5", "0"],
  "7": ["1", "2"],
  "8": ["3", "6", "0"],
  "9": ["4", "0", "7"],
};

// A single misread digit is the common OCR failure ("29" for 20, "9" for 0).
// Variants change one digit only; two simultaneous repairs are allowed because
// a column may lose two digits, but the original is always preferred.
function variants(text: string): { value: number; changes: number }[] {
  const trimmed = text.trim();
  const original = parseNumber(trimmed);
  if (original === null) return [];
  const out: { value: number; changes: number }[] = [{ value: original, changes: 0 }];
  if (!/^\d+$/.test(trimmed)) return out;
  for (let i = 0; i < trimmed.length; i++) {
    const digit = trimmed[i]!;
    for (const alt of CONFUSIONS[digit] ?? []) {
      const next = trimmed.slice(0, i) + alt + trimmed.slice(i + 1);
      const value = Number(next);
      if (value !== original && !out.some((o) => o.value === value)) out.push({ value, changes: 1 });
    }
  }
  return out;
}

function rowCoverage(mask: Mask | undefined, y: number, x0: number, x1: number): number {
  if (!mask) return 0;
  const yy = Math.round(y);
  if (yy < 1 || yy >= mask.height - 1) return 0;
  const left = Math.max(0, Math.round(x0));
  const right = Math.min(mask.width - 1, Math.round(x1));
  if (right <= left) return 0;
  let hits = 0;
  let total = 0;
  for (let x = left; x <= right; x++) {
    total++;
    if (mask.data[yy * mask.width + x] || mask.data[(yy - 1) * mask.width + x] || mask.data[(yy + 1) * mask.width + x]) hits++;
  }
  return total ? hits / total : 0;
}

function tickColumn(
  candidates: Text[],
  ink: Ink,
  surface: Surface | undefined,
  slots: Slot[],
  series: SeriesInfo | null,
): { ticks: Tick[]; axisX: number; step: number } | null {
  const numeric = candidates.filter((t) => {
    if (parseNumber(t.text) === null) return false;
    const c = centre(t.rect);
    // Numeric category labels are x slots, never y ticks.
    return !slots.some((s) => Math.abs(s.x - c.x) < Math.max(6, s.y === undefined ? 6 : 8) && Math.abs(s.y - c.y) < 12);
  });
  if (numeric.length < 2) return null;
  numeric.sort((a, b) => centre(a.rect).x - centre(b.rect).x);
  const heights = numeric.map((t) => t.rect.h);
  const height = median(heights);
  const tolerance = Math.max(9, height * 1.1);
  const columns: Text[][] = [];
  for (const text of numeric) {
    const x = centre(text.rect).x;
    const column = columns.find((col) => Math.abs(centre(col[0]!.rect).x - x) <= tolerance);
    if (column) column.push(text);
    else columns.push([text]);
  }
  const rect = surface && surface.confidence >= 0.45 ? surfaceInside(surface) : { x: 0, y: 0, w: ink.width, h: ink.height };
  let best: { ticks: Tick[]; axisX: number; step: number; score: number } | null = null;
  for (const column of columns) {
    if (column.length < 2) continue;
    const options = column.map((t) => ({ text: t, variants: variants(t.text) }));
    let chosen: { picks: { value: number; changes: number }[]; sequence: Sequence } | null = null;
    const consider = (picks: { value: number; changes: number }[]) => {
      const candidates2: Candidate[] = picks.map((pick, i) => ({
        value: pick.value,
        y: centre(column[i]!.rect).y,
        text: column[i]!,
        h: column[i]!.rect.h,
        changes: pick.changes,
      }));
      const sequence = validate(candidates2);
      if (!sequence) return;
      if (
        !chosen ||
        sequence.changes < chosen.sequence.changes ||
        (sequence.changes === chosen.sequence.changes && sequence.score > chosen.sequence.score)
      ) {
        chosen = { picks, sequence };
      }
    };
    const originals = options.map((o) => o.variants.find((v) => v.changes === 0)!);
    consider(originals);
    for (let i = 0; i < options.length; i++) {
      for (const variant of options[i]!.variants) {
        if (variant.changes === 0) continue;
        consider(originals.map((o, j) => (j === i ? variant : o)));
      }
    }
    for (let i = 0; i < options.length; i++) {
      for (let j = i + 1; j < options.length; j++) {
        for (const a of options[i]!.variants) {
          if (a.changes === 0) continue;
          for (const b of options[j]!.variants) {
            if (b.changes === 0) continue;
            consider(originals.map((o, k) => (k === i ? a : k === j ? b : o)));
          }
        }
      }
    }
    const chosenResult = chosen as { picks: { value: number; changes: number }[]; sequence: Sequence } | null;
    if (!chosenResult) continue;
    // Recovered ticks: every multiple of the step between the lowest and the
    // highest reading, accepted only when the ink shows a gridline/stub there.
    const chosenSeq = chosenResult.sequence;
    const picks = chosenResult.picks;
    const textsByValue = new Map<number, Text>();
    picks.forEach((p, i) => textsByValue.set(p.value, column[i]!));
    const values = picks.map((p) => p.value);
    const low = Math.min(...values);
    const high = Math.max(...values);
    const left = Math.max(...column.map((t) => t.rect.x + t.rect.w));
    const axisX = left + Math.max(4, height * 0.6);
    const ticks: Tick[] = picks.map((p, i) => ({ value: p.value, y: centre(column[i]!.rect).y, text: column[i]! }));
    for (let value = low + chosenSeq.step; value < high - 1e-9; value += chosenSeq.step) {
      if (values.some((v) => Math.abs(v - value) < 1e-6)) continue;
      const y = chosenSeq.slope * value + chosenSeq.intercept;
      if (y < rect.y + 2 || y > rect.y + rect.h - 2) continue;
      const coverage = rowCoverage(ink.mask, y, axisX - 2, rect.x + rect.w - 4);
      if (coverage >= 0.18) ticks.push({ value, y, recovered: true });
    }
    // A chart that starts at 5 still has its zero at the baseline: recover it
    // when the bars themselves (or a solid axis line) mark that row.
    if (low > 0) {
      const y = chosenSeq.intercept;
      const baseline = series?.baseline;
      const nearBars = baseline !== undefined && Math.abs(baseline - y) <= Math.max(5, height * 0.5);
      const coverage = rowCoverage(ink.mask, y, axisX - 2, rect.x + rect.w - 4);
      if (y > rect.y && y < rect.y + rect.h && (nearBars || coverage >= 0.5)) ticks.push({ value: 0, y, recovered: true });
    }
    ticks.sort((a, b) => a.y - b.y);
    const score = ticks.length * 10 + chosenSeq.score - Math.abs(centre(column[0]!.rect).x - rect.x) * 0.001;
    if (!best || score > best.score) best = { ticks, axisX, step: chosenSeq.step, score };
  }
  return best ? { ticks: best.ticks, axisX: best.axisX, step: best.step } : null;
}


// Axis pair selection that asks the ink for evidence instead of taking the
// longest lines: the pair must meet, be perpendicular, contain most of the
// linework, and stay out of the chrome. A 3D box has several long lines that
// meet; only its front edges are close to perpendicular and enclose the
// drawing, and geometry boards skip axes entirely.
export function selectAxes(ink: Ink): { x: Segment; y: Segment; score: number } | null {
  const diagonal = Math.hypot(ink.width, ink.height);
  let best: { x: Segment; y: Segment; score: number } | null = null;
  const points = ink.strokes.flatMap((s) => s.points);
  for (const x of ink.horizontal) {
    for (const y of ink.vertical) {
      const xa = x.a.x < x.b.x ? x.a : x.b;
      const xb = x.a.x < x.b.x ? x.b : x.a;
      const ya = y.a.y < y.b.y ? y.a : y.b;
      const yb = y.a.y < y.b.y ? y.b : y.a;
      const hx = xb.x - xa.x;
      const hy = xb.y - xa.y;
      const vx = yb.x - ya.x;
      const vy = yb.y - ya.y;
      const hl = Math.hypot(hx, hy);
      const vl = Math.hypot(vx, vy);
      if (hl < 1 || vl < 1) continue;
      const perp = 1 - Math.abs((hx * vx + hy * vy) / (hl * vl));
      if (perp < 0.85) continue;
      const verticalX = (ya.x + yb.x) / 2;
      const horizontalY = (xa.y + xb.y) / 2;
      const beyond = (v: number, a: number, b: number) => Math.max(0, Math.min(a, b) - v, v - Math.max(a, b));
      const apart = Math.hypot(beyond(verticalX, xa.x, xb.x), beyond(horizontalY, ya.y, yb.y));
      if (apart > diagonal * 0.06) continue;
      const box = { x0: Math.min(xa.x, xb.x), x1: Math.max(xa.x, xb.x), y0: Math.min(ya.y, yb.y), y1: Math.max(ya.y, yb.y) };
      const pad = diagonal * 0.03;
      let inside = 0;
      for (const p of points) {
        if (p.x >= box.x0 - pad && p.x <= box.x1 + pad && p.y >= box.y0 - pad && p.y <= box.y1 + pad) inside++;
      }
      const containment = points.length ? inside / points.length : 0;
      const lengthTerm = Math.min(1, Math.min(hl, vl) / diagonal);
      let penalty = 0;
      if (ink.surface && ink.surface.confidence >= 0.45) {
        const midX = (xa.x + xb.x + ya.x + yb.x) / 4;
        const midY = (xa.y + xb.y + ya.y + yb.y) / 4;
        if (!insideSurface(ink.surface, { x: midX, y: midY })) penalty += 0.6;
        if (chromeAt(ink.surface, midX, midY)) penalty += 0.6;
      }
      const score = 0.42 * lengthTerm + 0.2 * perp + 0.28 * containment + (apart === 0 ? 0.1 : 0) - penalty;
      if (!best || score > best.score) best = { x, y, score };
    }
  }
  return best;
}

export function readGrammar(ink: Ink, texts: Text[], surface?: Surface, series?: SeriesInfo | null): Grammar {
  const bounded = !!surface && surface.confidence >= 0.45;
  const rect = bounded ? surfaceInside(surface!) : { x: 0, y: 0, w: ink.width, h: ink.height };
  const heights = texts.map((t) => t.rect.h);
  const height = median(heights) || 8;
  const rows = rowsOf(texts, Math.max(2, height * 0.45));
  const vetoed: { text: Text; reason: string }[] = [];
  const veto = (text: Text, reason: string) => vetoed.push({ text, reason });

  // Axes are also the reference for category rows: a row of short labels
  // sitting under the horizontal axis belongs to the chart, even when it is
  // far from every other line of text.
  const picked = selectAxes(ink);
  const axisY = picked
    ? (picked.x.a.y + picked.x.b.y) / 2
    : series?.points.length
      ? Math.max(...series.points.map((p) => p.y))
      : null;

  // Rows that are interface chrome even without a detected band.
  const rowVeto = new Set<Row>();
  for (const row of rows) {
    const nearTop = row.y < rect.y + rect.h * 0.28;
    const nearBottom = row.y > rect.y + rect.h * 0.9;
    if (row.urls > 0) rowVeto.add(row);
    if (row.keycaps >= 3) rowVeto.add(row);
    const underAxis = axisY !== null && row.y >= axisY - height * 0.5 && row.y <= axisY + rect.h * 0.3;
    const ordered = [...row.texts].sort((a, b) => a.rect.x - b.rect.x);
    const shortWords = row.texts.length >= 3 && row.texts.every((t) => isShortLabel(t.text) && !/^-?\d+(?:[.,]\d+)?$/.test(t.text.trim()));
    const rowSpan = ordered[ordered.length - 1]!.rect.x + ordered[ordered.length - 1]!.rect.w - ordered[0]!.rect.x;
    const heights = row.texts.map((t) => t.rect.h);
    const balanced = Math.max(...heights) <= Math.min(...heights) * 1.8;
    const gaps = ordered.slice(1).map((t, i) => centre(t.rect).x - centre(ordered[i]!.rect).x);
    const pitch = median(gaps);
    const evenlySpaced = pitch > Math.max(4, height * 0.8) && gaps.every((g) => Math.abs(g - pitch) <= Math.max(4, pitch * 0.3));
    const periodic = shortWords && balanced && evenlySpaced && rowSpan > rect.w * 0.18;
    // A strip of small, evenly spread items near the top of the screen is
    // browser chrome, not a row of chart labels, even when one tab title is
    // longer than a category word. A row under the plot's X axis is always a
    // category row, never a tab strip.
    const headerStrip = !underAxis && nearTop && row.texts.length >= 3 && balanced && evenlySpaced && rowSpan > rect.w * 0.25 && row.h <= Math.max(10, height * 0.8);
    if (headerStrip) rowVeto.add(row);
    // Periodic spacing and sitting under the X axis are each enough to say a
    // row belongs to the chart; only the floating-UI and row heuristics below
    // would otherwise mistake it for interface chrome.
    if ((underAxis || periodic) && !headerStrip) continue;
    const shortRow = row.texts.length >= 3 && row.h <= height * 0.7;
    if (nearTop && shortRow && row.texts[row.texts.length - 1]!.rect.x + row.texts[row.texts.length - 1]!.rect.w - row.texts[0]!.rect.x > rect.w * 0.3) rowVeto.add(row);
    // Floating UI (a card or tooltip) sits alone, far from every other row.
    const nearest = rows.reduce((best, other) => (other === row ? best : Math.min(best, Math.abs(other.y - row.y))), Infinity);
    const span = row.texts[row.texts.length - 1]!.rect.x + row.texts[row.texts.length - 1]!.rect.w - row.texts[0]!.rect.x;
    const hasWord = row.texts.some((t) => !/^-?\d+(?:[.,]\d+)?$/.test(t.text.trim()));
    if (nearest > height * 2.5 && (nearTop || nearBottom) && row.texts.length >= 2 && span > rect.w * 0.35 && hasWord) rowVeto.add(row);
  }

  for (const text of texts) {
    const c = centre(text.rect);
    const row = rows.find((r) => r.texts.includes(text));
    if (bounded && !(c.x >= rect.x - 2 && c.x <= rect.x + rect.w + 2 && c.y >= rect.y - 2 && c.y <= rect.y + rect.h + 2)) {
      veto(text, "outside-surface");
      continue;
    }
    if (bounded && chromeAt(surface!, c.x, c.y)) {
      veto(text, "chrome-band");
      continue;
    }
    if (URL_RE.test(text.text)) {
      veto(text, "url");
      continue;
    }
    if (row && rowVeto.has(row)) {
      veto(text, row.urls > 0 ? "url-row" : row.keycaps >= 3 ? "keyboard-row" : "ui-row");
      continue;
    }
  }
  const vetoSet = new Set(vetoed.map((v) => v.text));
  const kept = texts.filter((t) => !vetoSet.has(t));
  const keptRows = rowsOf(kept, Math.max(2, height * 0.45));
  const slots = findSlots(kept, surface, series ?? null, keptRows, height);
  const slotTexts = new Set(slots.map((s) => s.rect).filter(Boolean));
  const tickCandidates = kept.filter((t) => !slotTexts.has(t.rect));
  const column = tickColumn(tickCandidates, ink, surface, slots, series ?? null);
  const yTicks = column?.ticks ?? [];
  const axisX = column?.axisX ?? (bounded ? rect.x + rect.w * 0.1 : ink.width * 0.1);
  const tickStep = column?.step ?? 0;

  const hasFormula = kept.some((t) => FORMULA_RE.test(t.text));
  const hasAxes = !!picked && picked.score >= 0.45;
  const chartEvidence = yTicks.length >= 3 || slots.length >= 3;
  const mode: Grammar["mode"] =
    hasFormula && !chartEvidence
      ? "formula"
      : series && chartEvidence
        ? "chart"
        : ink.shapes.length >= 4 || (ink.shapes.length >= 2 && !chartEvidence && !series)
          ? "geometry"
          : chartEvidence || hasAxes
            ? "chart"
            : "unknown";

  return { mode, kept, vetoed, xSlots: slots, yTicks, axisX, tickStep, bounded };
}
