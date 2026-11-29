// Turns found ink and read text into a Board with fixed rules, no AI.
// Output coordinates are 0-1000 of the image, like the web prototype.

import { boardCoordinate, formatCoordinate, formatNumberId, STEM_KIND_CATEGORY, STEM_KIND_LABEL, STEM_KIND_SPOKEN, type AxisScale, type AxisTick, type Board, type BoardAnalysis, type BoardCalibration, type BoardKind, type BoardLabel, type BoardLine, type BoardMark, type Point } from "../board";
import { analyzeGeneralBoard, analyzeGraph, FORMULA_RE, pointPhase, smoothPolyline, type PlottedInput } from "./interpret";
import { components, inkMask, type Gray, type Ink, type Rect, type Segment } from "./ink";

export type Text = { text: string; confidence: number; rect: Rect };

// Below this, a reading is shown to testers but never spoken as fact.
export const SURE = 0.6;

// Written characters are roughly as wide as they are tall, so a real text box
// is short and about as long as its characters. The OCR model sometimes reports
// a few letters over a whole drawing (seen on a real phone: "IA" over a graph);
// trusting that box erases the drawing before lines are traced.
const NON_LATIN_CJK = /[\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/;

export function looksLikeText(t: Text, width: number, height: number) {
  const trimmed = t.text.trim();
  if (!trimmed || NON_LATIN_CJK.test(trimmed)) return false;
  const chars = Math.max(1, trimmed.length);
  return t.rect.h <= 0.2 * Math.min(width, height) && t.rect.w <= t.rect.h * (chars + 2) * 1.5;
}

// The reader can return the numbers of a scale as one word (seen on a
// tester's paper graph: "2 4 8 10" read as "24810", which a voice says as one
// large number). Where the ink in the word's box has gaps wider than half the
// digits' height, those are separate numbers, and the digits are shared out by
// each group's width. The digits' own height, not the box's: the reader pads
// its box (seen on the same graph: gaps of 21 px between numbers, 3 px inside
// "10", read as "24, 810" when judged by its padded box). Anything but plain digits is
// left alone.
export function splitNumbers(t: Text, gray: Gray): Text[] {
  const digits = t.text.trim();
  // Negative numbers run together ("-3-2" on a tester's x axis) part at
  // each minus, sharing the box by their characters.
  if (/^(?:[-−–—]\d+){2,}$/.test(digits)) {
    let at = 0;
    return digits.match(/[-−–—]\d+/g)!.map((text) => {
      const x = t.rect.x + (t.rect.w * at) / digits.length;
      at += text.length;
      return { text, confidence: t.confidence, rect: { x, y: t.rect.y, w: (t.rect.w * text.length) / digits.length, h: t.rect.h } };
    });
  }
  if (!/^\d{2,}$/.test(digits)) return [t];
  const { data, width: w } = gray;
  const x0 = Math.max(0, Math.floor(t.rect.x));
  const x1 = Math.min(w, Math.ceil(t.rect.x + t.rect.w));
  const y0 = Math.max(0, Math.floor(t.rect.y));
  const y1 = Math.min(gray.height, Math.ceil(t.rect.y + t.rect.h));
  const values: number[] = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) values.push(data[y * w + x]!);
  const paper = values.sort((a, b) => a - b)[values.length >> 1] ?? 0;
  const ink = (x: number, y: number) => Math.abs(data[y * w + x]! - paper) > 40;
  const inked = (x: number) => {
    for (let y = y0; y < y1; y++) if (ink(x, y)) return true;
    return false;
  };
  let top = y1;
  let bottom = y0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++)
      if (ink(x, y)) {
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        break;
      }
  const gap = Math.max(2, (bottom - top + 1) * 0.5);
  const groups: { from: number; to: number }[] = [];
  for (let x = x0; x < x1; x++) {
    if (!inked(x)) continue;
    const last = groups.at(-1);
    if (last && x - last.to <= gap) last.to = x;
    else groups.push({ from: x, to: x });
  }
  if (groups.length < 2) return [t];
  const widths = groups.map((g) => g.to - g.from + 1);
  const perDigit = widths.reduce((a, b) => a + b, 0) / digits.length;
  const counts = widths.map((width) => Math.max(1, Math.round(width / perDigit)));
  if (counts.reduce((a, b) => a + b, 0) !== digits.length) return [t];
  let at = 0;
  return groups.map((g, k) => {
    const text = digits.slice(at, (at += counts[k]!));
    return { text, confidence: t.confidence, rect: { x: g.from, y: t.rect.y, w: g.to - g.from + 1, h: t.rect.h } };
  });
}

// A number as a scale writes it: maybe a minus, digits, maybe a decimal part.
export const NUMBER = /^[-−–—]?\d+([.,]\d+)?$/;

// Reach beside an axis to collect scale labels (wide enough for decimal labels like "0.5").
const SCALE_REACH = 0.09;

// Common single-digit handwriting OCR confusions (e.g. a looped "4" read as "9").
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

function isConfusableDigit(seen: string, expected: string): boolean {
  if (seen === expected) return true;
  if (seen.length !== expected.length) return false;
  let diffs = 0;
  for (let i = 0; i < seen.length; i++) {
    if (seen[i] === expected[i]) continue;
    diffs++;
    if (diffs > 1) return false;
    if (!(DIGIT_CONFUSIONS[expected[i]!]?.includes(seen[i]!) ?? false)) return false;
  }
  return diffs === 1;
}

// An axis's scale: the numbers read beside it, in the row they are written
// in, as far along the axis as each one sits. size is how tall they are.
function scaleOf({ a, b }: Segment, texts: Text[], reach: number) {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  const along = (p: Point) => (p.x - a.x) * ux + (p.y - a.y) * uy;
  const across = (p: Point) => -(p.x - a.x) * uy + (p.y - a.y) * ux;
  const middle = (values: number[]) => values.sort((p, q) => p - q)[values.length >> 1]!;
  const near = texts.filter((t) => {
    const c = centre(t.rect);
    return NUMBER.test(t.text.trim()) && Math.abs(across(c)) <= reach && along(c) >= -reach && along(c) <= len + reach;
  });
  if (!near.length) return null;
  const size = middle(near.map((t) => t.rect.h));
  const row = middle(near.map((t) => across(centre(t.rect))));
  const numbers = near.filter((t) => Math.abs(across(centre(t.rect)) - row) <= size * 1.2).sort((p, q) => along(centre(p.rect)) - along(centre(q.rect)));
  return { a, b, len, ux, uy, along, across, size, row, numbers };
}

// Ink beside an axis that no reading explains, in line with the axis's other
// numbers: a scale number the reader missed (seen on a tester's paper graphs:
// lone "1"s, "-1" and "-2" were never found, even read again zoomed in).
// Small pieces side by side, like a minus and its digit, make one mark; ink
// that touches the axis is a tick. guess is what the shape alone says: a lone
// upright stroke is a "1", after a dash a "-1". minus: it starts with a dash,
// or is one.
export type Mark = { rect: Rect; guess: string | null; minus: boolean };

export function unreadMarks(gray: Gray, axes: Segment[], texts: Text[]): Mark[] {
  const mask = inkMask(gray);
  const { width: w, height: h } = gray;
  const marks: Mark[] = [];
  const known = (p: Point) => [...texts.map((t) => t.rect), ...marks.map((m) => m.rect)].some((r) => p.x >= r.x - 1 && p.x <= r.x + r.w + 1 && p.y >= r.y - 1 && p.y <= r.y + r.h + 1);
  for (const axis of axes) {
    const scale = scaleOf(axis, texts, Math.hypot(w, h) * SCALE_REACH);
    if (!scale) continue;
    const { a, b, len, ux, uy, along, across, size, row } = scale;

    // The pieces of ink in the numbers' row, cut out around the axis.
    const ends = [a, b].flatMap((p) => [-1, 1].map((k) => ({ x: p.x - uy * (row + k * size * 1.5), y: p.y + ux * (row + k * size * 1.5) })));
    const x0 = Math.max(0, Math.floor(Math.min(...ends.map((p) => p.x)) - size));
    const y0 = Math.max(0, Math.floor(Math.min(...ends.map((p) => p.y)) - size));
    const x1 = Math.min(w, Math.ceil(Math.max(...ends.map((p) => p.x)) + size));
    const y1 = Math.min(h, Math.ceil(Math.max(...ends.map((p) => p.y)) + size));
    if (x1 <= x0 || y1 <= y0) continue;
    const cut = new Uint8Array((x1 - x0) * (y1 - y0));
    for (let y = y0; y < y1; y++) cut.set(mask.data.subarray(y * w + x0, y * w + x1), (y - y0) * (x1 - x0));
    const pieces: Rect[] = [];
    for (const c of components({ data: cut, width: x1 - x0, height: y1 - y0 })) {
      const r = { x: c.x0 + x0, y: c.y0 + y0, w: c.x1 - c.x0 + 1, h: c.y1 - c.y0 + 1 };
      if (Math.max(r.w, r.h) > size * 1.6 || Math.max(r.w, r.h) < size * 0.2) continue;
      const mid = centre(r);
      if (Math.abs(across(mid) - row) > size || along(mid) < -size || along(mid) > len + size) continue;
      let gap = Infinity;
      for (const i of c.pixels) gap = Math.min(gap, Math.abs(across({ x: (i % (x1 - x0)) + x0, y: Math.floor(i / (x1 - x0)) + y0 })));
      if (gap < Math.max(1.5, size * 0.12) || known(mid)) continue; // a tick, or read already
      pieces.push(r);
    }

    // Side by side and close: one written number.
    const dash = (r: Rect) => r.w >= r.h * 1.5 && r.h <= size * 0.4;
    const stroke = (r: Rect) => r.h >= size * 0.4 && r.w <= r.h * 0.5;
    pieces.sort((p, q) => p.x - q.x);
    const groups: Rect[][] = [];
    // Pieces of other numbers can sit between in x (up a y axis), so each
    // piece joins the group on its own line. A minus may stand further off its
    // digits than digits from each other.
    for (const r of pieces) {
      const group = groups.find((g) => {
        const last = g.at(-1)!;
        return r.x - (last.x + last.w) <= size * (dash(last) ? 1 : 0.5) && Math.abs(centre(r).y - centre(last).y) <= size * 0.7;
      });
      if (group) group.push(r);
      else groups.push([r]);
    }
    for (const group of groups) {
      if (group.length > 3) continue;
      const left = Math.min(...group.map((r) => r.x));
      const top = Math.min(...group.map((r) => r.y));
      const rect = { x: left, y: top, w: Math.max(...group.map((r) => r.x + r.w)) - left, h: Math.max(...group.map((r) => r.y + r.h)) - top };
      const one = stroke(group.at(-1)!) && group.slice(0, -1).every(dash);
      marks.push({ rect, guess: one ? (group.length > 1 ? "-1" : "1") : null, minus: dash(group[0]!) });
    }
  }
  return marks;
}

const valueOf = (text: string) => parseFloat(text.trim().replace(/^[−–—]/, "-").replace(",", "."));

// Fixes a scale's readings by the order its numbers run in. Only what the
// order proves is changed:
// - a number that breaks the order where its negative would fit lost its minus
//   (seen on a tester's graph: down the y axis "2, 1, 0, -1, 2", the last
//   written "-2" with a dash the reader left out);
// - a letter or low-confidence garble in the row where the numbers either side
//   say a whole number goes is that digit (seen on paper graphs: "1, a, 3" or
//   "1, ?, 3" where the 2 was read with low confidence);
// - a handwritten digit at an evenly spaced tick that matches a known OCR
//   confusion for the expected next value (e.g. "1, 2, 3, 9" where "4" was read
//   as "9" at the exact 1-step spacing);
// - a round letter by the crossing of two scales that run through zero is the
//   origin's 0 (seen there too: read as "a");
// - an unread mark one step past either end is the scale's next number, if a
//   minus in front agrees; so is a word of letters there with a minus before
//   it (seen there too: the "-2" under "-1", its 2 read as "n" or "nt" however
//   close it was looked at);
// - unread ink where the even steps put a number between two read ones is
//   that number (seen there too: a "-1" the line crosses, and the "0" under
//   the origin, never found).
export function fixScales(axes: Segment[], texts: Text[], gray: Gray, unread: Mark[] = []): Text[] {
  const out = texts.map((t) => ({ ...t }));
  const reach = Math.hypot(gray.width, gray.height) * SCALE_REACH;
  const scales = axes.flatMap((axis) => scaleOf(axis, out, reach) ?? []);
  const DECIMAL_GARBLE = /^[oO0][.,]?([fFsSbB])$/;
  const GARBLE_DIGIT: Record<string, string> = { f: "5", F: "5", s: "5", S: "5", b: "6", B: "6" };

  for (const { numbers, along, across, row, size } of scales) {
    // Rescue handwritten decimal garbles sitting in a decimal scale row (e.g. "0.5" read as "of").
    const hasDecimals = numbers.some((n) => /^0[.,]\d+$/.test(n.text.trim()));
    if (hasDecimals) {
      for (const t of out) {
        if (NUMBER.test(t.text.trim())) continue;
        const m = t.text.trim().match(DECIMAL_GARBLE);
        if (!m) continue;
        const c = centre(t.rect);
        if (Math.abs(across(c) - row) > size * 1.4) continue;
        const digit = GARBLE_DIGIT[m[1]!];
        if (!digit) continue;
        const sep = numbers.find((n) => n.text.includes(",")) ? "," : ".";
        t.text = `0${sep}${digit}`;
        t.confidence = Math.max(t.confidence, SURE);
        numbers.push(t);
      }
      numbers.sort((p, q) => along(centre(p.rect)) - along(centre(q.rect)));
    }
    const values = numbers.map((t) => valueOf(t.text));
    let rising = 0;
    for (let i = 1; i < values.length; i++) rising += Math.sign(values[i]! - values[i - 1]!);
    const up = Math.sign(rising);
    if (!up) continue;
    const wrong = (i: number, v: number) => (i > 0 && Math.sign(v - values[i - 1]!) !== up ? 1 : 0) + (i < values.length - 1 && Math.sign(values[i + 1]! - v) !== up ? 1 : 0);
    for (let i = 0; i < values.length; i++) {
      if (!(values[i]! > 0) || wrong(i, -values[i]!) >= wrong(i, values[i]!)) continue;
      values[i] = -values[i]!;
      numbers[i]!.text = `-${numbers[i]!.text.trim()}`;
    }
    const at = numbers.map((t) => along(centre(t.rect)));
    // Repair a single letter OR a low-confidence / non-numeric garble sitting in
    // the scale row between two known numbers at an integer-aligned position.
    for (const t of out) {
      const c = centre(t.rect);
      const trimmed = t.text.trim();
      const k = at.findIndex((p) => p > along(c));
      const candidateToken = /^\p{L}$/u.test(trimmed) || (!NUMBER.test(trimmed) && (t.confidence < SURE || trimmed.length <= 2));
      if (!candidateToken || Math.abs(across(c) - row) > size || k < 1) continue;
      const value = values[k - 1]! + ((values[k]! - values[k - 1]!) * (along(c) - at[k - 1]!)) / (at[k]! - at[k - 1]!);
      const whole = Math.round(value);
      if (Math.abs(value - whole) <= 0.25 && whole !== values[k - 1] && whole !== values[k]) {
        Object.assign(t, { text: String(whole), confidence: Math.max(t.confidence, SURE) });
      }
    }

    // Re-read the scale's numbers after repairing interior garbles (e.g. "1, ?, 3, 9" -> "1, 2, 3, 9")
    // so an evenly spaced tail/end outlier like "9" for "4" can be caught cleanly.
    const refreshed = out
      .filter((t) => NUMBER.test(t.text.trim()) && Math.abs(across(centre(t.rect)) - row) <= size * 1.2)
      .sort((p, q) => along(centre(p.rect)) - along(centre(q.rect)));
    const rVals = refreshed.map((t) => valueOf(t.text));
    const rAt = refreshed.map((t) => along(centre(t.rect)));
    if (rVals.length >= 3) {
      const diffs = rVals.slice(1).map((v, i) => Math.abs(v - rVals[i]!)).filter((d) => d > 0);
      const minStep = Math.min(...diffs);
      // Count how many consecutive pairs match the minimal step cleanly.
      const stepPairs: number[] = [];
      for (let i = 1; i < rVals.length; i++) {
        if (Math.abs(Math.abs(rVals[i]! - rVals[i - 1]!) - minStep) < 1e-6) {
          stepPairs.push(Math.abs(rAt[i]! - rAt[i - 1]!));
        }
      }
      if (stepPairs.length >= 2) {
        stepPairs.sort((p, q) => p - q);
        const unitGap = stepPairs[stepPairs.length >> 1]!;
        // Check end ticks for a single-digit OCR confusion (e.g. "1, 2, 3, 9" at equal spacing).
        for (const [idx, neighborIdx, dir] of [
          [rVals.length - 1, rVals.length - 2, 1],
          [0, 1, -1],
        ] as const) {
          const expected = +(rVals[neighborIdx]! + dir * up * minStep).toFixed(6);
          const actual = rVals[idx]!;
          if (Math.abs(actual - expected) < 1e-6) continue;
          const distPx = Math.abs(rAt[idx]! - rAt[neighborIdx]!);
          if (Math.abs(distPx - unitGap) <= unitGap * 0.35 && isConfusableDigit(refreshed[idx]!.text.trim(), String(expected))) {
            refreshed[idx]!.text = String(expected);
            refreshed[idx]!.confidence = Math.max(refreshed[idx]!.confidence, SURE);
            rVals[idx] = expected;
          }
        }
      }
    }

    if (values.length < 3) continue;
    const step = Math.min(...values.slice(1).map((v, i) => Math.abs(v - values[i]!)).filter((d) => d > 0));
    // How far apart the numbers stand per step, as most of them do.
    const gap = values.slice(1).map((v, i) => Math.abs(at[i + 1]! - at[i]!) / (Math.abs(v - values[i]!) / step)).sort((p, q) => p - q)[(values.length - 1) >> 1]!;
    const inRow = (r: Rect) => Math.abs(across(centre(r)) - row) <= size;
    const dashes = unread.filter((m) => m.minus && m.rect.w >= m.rect.h * 1.5 && m.rect.h <= size * 0.4 && inRow(m.rect));
    // A minus just left of r, on its line.
    const minusBefore = (r: Rect) =>
      dashes.find(({ rect: d }) => r.x - (d.x + d.w) <= size && r.x - (d.x + d.w) >= -size * 0.2 && Math.abs(centre(d).y - centre(r).y) <= size * 0.7);
    const candidates = [
      ...unread.filter((m) => !dashes.includes(m) && inRow(m.rect)).map((m) => ({ rect: m.rect, minus: m.minus, word: null as Text | null })),
      ...out.filter((t) => /^\p{L}{1,3}$/u.test(t.text.trim()) && inRow(t.rect) && minusBefore(t.rect)).map((t) => ({ rect: t.rect, minus: false, word: t as Text | null })),
    ];
    for (const candidate of candidates) {
      const before = minusBefore(candidate.rect);
      const r = before ? union(before.rect, candidate.rect) : candidate.rect;
      const c = centre(r);
      for (const [end, side] of [[0, -1], [values.length - 1, 1]] as const) {
        const beyond = (along(c) - at[end]!) * side;
        const next = values[end]! + side * up * step;
        if (beyond < gap * 0.5 || beyond > gap * 2 || next < 0 !== (candidate.minus || !!before) || values.includes(next)) continue;
        const text = { text: String(+next.toFixed(6)), confidence: SURE, rect: r };
        if (candidate.word) Object.assign(candidate.word, text);
        else out.push(text);
      }
    }
  }
  const [x, y] = scales;
  const throughZero = (s: NonNullable<ReturnType<typeof scaleOf>>) => s.numbers.some((t) => valueOf(t.text) < 0) && s.numbers.some((t) => valueOf(t.text) > 0);
  if (x && y && scales.length === 2 && throughZero(x) && throughZero(y)) {
    const crossing = meeting(x, y);
    const size = Math.max(x.size, y.size);
    for (const t of out) if (/^[oOaQD]$/.test(t.text.trim()) && dist(centre(t.rect), crossing) <= size * 1.5) Object.assign(t, { text: "0", confidence: Math.max(t.confidence, SURE) });
  }

  const mask = inkMask(gray);
  const lines = axes.map(({ a, b }) => ({ a, ux: (b.x - a.x) / (dist(a, b) || 1), uy: (b.y - a.y) / (dist(a, b) || 1) }));
  for (const axis of axes) {
    const scale = scaleOf(axis, out, reach);
    if (!scale) continue;
    const { numbers, along, across, row, size, a, ux, uy } = scale;
    const values = numbers.map((t) => valueOf(t.text));
    const distinct = [...new Set(values)].sort((p, q) => p - q);
    if (distinct.length < 3) continue;
    const step = Math.min(...distinct.slice(1).map((v, i) => v - distinct[i]!));
    if (!distinct.every((v) => Math.abs((v - distinct[0]!) / step - Math.round((v - distinct[0]!) / step)) < 1e-6)) continue;
    const missing: Text[] = [];
    for (let i = 1; i < numbers.length; i++) {
      const [v0, v1, p0, p1] = [values[i - 1]!, values[i]!, along(centre(numbers[i - 1]!.rect)), along(centre(numbers[i]!.rect))];
      const steps = Math.round(Math.abs(v1 - v0) / step);
      const w = (numbers[i - 1]!.rect.w + numbers[i]!.rect.w) / 2;
      const h = (numbers[i - 1]!.rect.h + numbers[i]!.rect.h) / 2;
      for (let j = 1; j < steps; j++) {
        const value = +(v0 + Math.sign(v1 - v0) * j * step).toFixed(6);
        if (distinct.includes(value)) continue;
        // Look about where the steps put it: hands space a scale unevenly.
        const p = p0 + ((p1 - p0) * j) / steps;
        const reachAlong = (Math.abs(p1 - p0) / steps) * 0.35;
        const c = { x: a.x + ux * p - uy * row, y: a.y + uy * p + ux * row };
        const r = Math.ceil(Math.max(reachAlong, size));
        const x0 = Math.max(0, Math.floor(c.x - r));
        const y0 = Math.max(0, Math.floor(c.y - r));
        const cw = Math.min(mask.width, Math.ceil(c.x + r) + 1) - x0;
        const ch = Math.min(mask.height, Math.ceil(c.y + r) + 1) - y0;
        if (cw <= 0 || ch <= 0) continue;
        const cut = new Uint8Array(cw * ch);
        for (let y = y0; y < y0 + ch; y++)
          for (let x = x0; x < x0 + cw; x++) {
            const q = { x, y };
            if (!mask.data[y * mask.width + x] || Math.abs(along(q) - p) > reachAlong || Math.abs(across(q) - row) > size * 0.8) continue;
            if (!out.some((t) => x >= t.rect.x && x <= t.rect.x + t.rect.w && y >= t.rect.y && y <= t.rect.y + t.rect.h)) cut[(y - y0) * cw + x - x0] = 1;
          }
        // Ink joined to an axis is the axis, or a stroke a hand drew beside it.
        let count = 0;
        let sx = 0;
        let sy = 0;
        for (const piece of components({ data: cut, width: cw, height: ch })) {
          const points = piece.pixels.map((i) => ({ x: (i % cw) + x0, y: Math.floor(i / cw) + y0 }));
          if (points.some(({ x, y }) => lines.some((l) => Math.abs(-(x - l.a.x) * l.uy + (y - l.a.y) * l.ux) < 2))) continue;
          for (const q of points) {
            count++;
            sx += q.x;
            sy += q.y;
          }
        }
        if (count >= h * 0.5) missing.push({ text: String(value), confidence: SURE, rect: { x: sx / count - w / 2, y: sy / count - h / 2, w, h } });
      }
    }
    // Only on a scale mostly read: a guess is never most of it.
    if (missing.length <= distinct.length) out.push(...missing);
  }

  // A scale number's box is at least as big as the scale's others of as many
  // characters, where it was read: the reader can box only part of one (seen
  // on a tester's x axis: "-1" boxed on its minus), and a "1" alone is too
  // thin to find with a finger.
  for (const axis of axes) {
    const numbers = scaleOf(axis, out, reach)?.numbers ?? [];
    const typical = (t: Text, side: "w" | "h") => {
      const like = numbers.filter((n) => n.text.trim().length === t.text.trim().length).map((n) => n.rect[side]).sort((p, q) => p - q);
      return like[like.length >> 1]!;
    };
    for (const t of numbers) {
      const w = Math.max(t.rect.w, typical(t, "w"));
      const h = Math.max(t.rect.h, typical(t, "h"));
      t.rect = { x: t.rect.x + (t.rect.w - w) / 2, y: t.rect.y + (t.rect.h - h) / 2, w, h };
    }
  }
  return out;
}

// Fits a robust linear mapping (Theil-Sen median slope) from 0-1000 board
// coordinates along an axis to its numeric scale values.
function fitAxisScale(
  axis: Segment,
  numbers: Text[],
  np: (p: Point) => Point,
  origin?: Point,
): AxisScale | undefined {
  const a = np(axis.a);
  const b = np(axis.b);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 1) return undefined;
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  const proj = (p: Point) => (p.x - a.x) * ux + (p.y - a.y) * uy;

  const samples = numbers
    .map((t) => ({ p: proj(np(centre(t.rect))), v: valueOf(t.text), raw: t.text.trim() }))
    .filter((s) => Number.isFinite(s.v));

  // If only one non-zero scale number was read, anchor 0 at the axis intersection.
  if (samples.length === 1 && origin && Math.abs(samples[0]!.v) > 1e-9) {
    samples.push({ p: proj(np(origin)), v: 0, raw: "0" });
  }
  if (samples.length < 2) return undefined;

  const slopes: number[] = [];
  for (let i = 0; i < samples.length; i++) {
    for (let j = i + 1; j < samples.length; j++) {
      const dp = samples[j]!.p - samples[i]!.p;
      if (Math.abs(dp) < 5) continue;
      slopes.push((samples[j]!.v - samples[i]!.v) / dp);
    }
  }
  if (!slopes.length) return undefined;
  slopes.sort((p, q) => p - q);
  const slope = slopes[slopes.length >> 1]!;
  if (!Number.isFinite(slope) || Math.abs(slope) < 1e-9) return undefined;

  const intercepts = samples.map((s) => s.v - slope * s.p).sort((p, q) => p - q);
  const intercept = intercepts[intercepts.length >> 1]!;

  // Choose display precision from the scale's decimal places (at least 1 decimal for smooth interpolation).
  const maxFrac = samples.reduce((m, s) => {
    const match = s.raw.match(/[.,](\d+)/);
    return Math.max(m, match ? match[1]!.length : 0);
  }, 0);
  const decimals = Math.min(3, Math.max(1, maxFrac + (maxFrac > 0 ? 1 : 0)));

  // Build monotonic tick anchors along the axis so piecewise-linear interpolation
  // stays exact at every tick, even on hand-drawn non-uniform scales (e.g. 0.1, 0.2, 0.5).
  const rawTicks = samples
    .map((s) => ({
      pos: s.p,
      value: s.v,
      label: formatNumberId(s.v, maxFrac),
      point: { x: Math.round(a.x + ux * s.p), y: Math.round(a.y + uy * s.p) },
    }))
    .sort((p, q) => p.pos - q.pos);

  // Deduplicate very close projections and keep only strictly monotonic ticks
  // aligned with the dominant slope direction.
  const dir = Math.sign(slope);
  const ticks: AxisTick[] = [];
  for (const tk of rawTicks) {
    const prev = ticks.at(-1);
    if (!prev) {
      ticks.push(tk);
      continue;
    }
    if (tk.pos - prev.pos < 8) continue;
    if (Math.sign(tk.value - prev.value) === dir) ticks.push(tk);
  }

  // If origin -> 0 wasn't already in samples and sits strictly before/after all
  // ticks in the same monotonic direction, add it as an anchor so values between
  // the origin and the first tick interpolate cleanly.
  if (origin && ticks.length >= 2 && !ticks.some((tk) => Math.abs(tk.value) < 1e-6)) {
    const oPos = proj(np(origin));
    const oPoint = { x: Math.round(a.x + ux * oPos), y: Math.round(a.y + uy * oPos) };
    const first = ticks[0]!;
    const last = ticks[ticks.length - 1]!;
    if (oPos < first.pos - 8 && Math.sign(first.value - 0) === dir) {
      ticks.unshift({ pos: oPos, value: 0, label: "0", point: oPoint });
    } else if (oPos > last.pos + 8 && Math.sign(0 - last.value) === dir) {
      ticks.push({ pos: oPos, value: 0, label: "0", point: oPoint });
    }
  }

  return { ax: a.x, ay: a.y, ux, uy, slope, intercept, decimals, ...(ticks.length >= 2 ? { ticks } : {}) };
}

// Where two lines meet, or the first line's start if they run side by side.
function meeting(p: { a: Point; ux: number; uy: number }, q: { a: Point; ux: number; uy: number }): Point {
  const cross = p.ux * q.uy - p.uy * q.ux;
  if (Math.abs(cross) < 1e-9) return p.a;
  const t = ((q.a.x - p.a.x) * q.uy - (q.a.y - p.a.y) * q.ux) / cross;
  return { x: p.a.x + p.ux * t, y: p.a.y + p.uy * t };
}

// A scale as spoken: its numbers, smallest first. Evenly stepped numbers with
// a few unread between them are filled in, as long as most were read: the
// reader misses a "-1" a line crosses, but the scale still has it.
function spokenScale(numbers: Text[]): string[] {
  const values = [...new Set(numbers.map((t) => valueOf(t.text)))].sort((a, b) => a - b);
  const say = (list: number[]) => list.map((v) => String(+v.toFixed(6)).replace(".", ","));
  if (values.length < 3) return say(values);
  const step = Math.min(...values.slice(1).map((v, i) => v - values[i]!));
  const whole = (v: number) => Math.abs(v - Math.round(v)) < 1e-6;
  const steps = Math.round((values.at(-1)! - values[0]!) / step);
  if (!values.every((v) => whole((v - values[0]!) / step)) || steps + 1 > values.length * 2) return say(values);
  return say(Array.from({ length: steps + 1 }, (_, i) => values[0]! + i * step));
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const union = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
const centre = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const length = (s: Segment) => dist(s.a, s.b);

function distanceToPolyline(p: Point, points: Point[]) {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
  }
  return best;
}

function closestPointOnPolyline(p: Point, points: Point[]): Point {
  let best = points[0]!;
  let bestD = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
    const q = { x: a.x + t * dx, y: a.y + t * dy };
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return best;
}

// "naik lalu turun": the direction of a curve read left to right. Small wobbles
// under minStep are ignored.
export function trend(points: Point[], minStep: number): string {
  // Walk the stroke as drawn, left end first. Sorting by x would shuffle an
  // arm that curls back (common by hand) into a zigzag.
  const walk = points[0]!.x <= points[points.length - 1]!.x ? points : [...points].reverse();
  const words: string[] = [];
  let anchor = walk[0]!;
  for (const p of walk) {
    const rise = anchor.y - p.y; // image y grows downward
    if (Math.abs(rise) < minStep) continue;
    const word = rise > 0 ? "naik" : "turun";
    if (words[words.length - 1] !== word) words.push(word);
    anchor = p;
  }
  return words.length ? words.join(" lalu ") : "datar";
}

const WORDS = ["nol", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh"];
// Counts we write ourselves are spelled out, so no voice can read them in English.
export const count = (n: number) => WORDS[n] ?? String(n);

// A second, closer read of part of the photo (the numbers along an axis) on
// top of the first. Readings of the same place overlap; the first one stays,
// unless the closer look split it into several (seen on a tester's graph: "3"
// over "3" and "2" written one above the other). What the first read missed
// is added.
export function withCloserLook(first: Text[], closer: Text[]): Text[] {
  const overlap = (a: Rect, b: Rect) => {
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w > 0 && h > 0 && w * h > 0.25 * Math.min(a.w * a.h, b.w * b.h);
  };
  const out: Text[] = [];
  for (const f of first) {
    const hits = closer.filter((c) => overlap(f.rect, c.rect));
    if (hits.length === 0) {
      out.push(f);
      continue;
    }
    // Closer pass is 3x zoomed & axis-and-tick-masked: replace f whenever closer
    // split it, f was non-numeric (e.g. "of" -> "0.5"), or closer returned a
    // cleaner/shorter numeric reading (e.g. "0.17" -> "0.1") or higher confidence.
    const fTrim = f.text.trim();
    const fIsNum = NUMBER.test(fTrim);
    const cleaner = hits.some(
      (c) => !fIsNum || c.text.trim().length < fTrim.length || c.confidence >= f.confidence - 0.05,
    );
    if (hits.length >= 2 || cleaner) continue;
    out.push(f);
  }
  for (const c of closer) {
    if (!out.some((o) => overlap(o.rect, c.rect))) out.push(c);
  }
  return out;
}

// Texts as a reader goes: line by line from the top, left to right in a line.
// The text reader returns them in no useful order (seen on a Galaxy A55: the
// numbers under an axis spoken as "10, 2, 4, 6, 8"). Words whose middles are
// within about half a word's height of each other share a line.
function readingOrder(list: Text[]): Text[] {
  const rows: Text[][] = [];
  for (const t of [...list].sort((a, b) => centre(a.rect).y - centre(b.rect).y)) {
    const row = rows.at(-1);
    const first = row?.[0];
    if (row && first && Math.abs(centre(t.rect).y - centre(first.rect).y) < Math.max(t.rect.h, first.rect.h) * 0.6) row.push(t);
    else rows.push([t]);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.rect.x - b.rect.x));
}

const tidy = (text: string) => text.trim().replace(/\s+/g, " ");
const isShortName = (text: string) => /^[\p{L}\p{N}]{1,3}$/u.test(text) && text.length <= 3;
// A marker is an X, not a name: the reader wraps it in stray punctuation
// ("x."), or glues a digit to it ("4x"). The glued digit only counts as a
// marker right on the stroke (see buildBoard), so a scale label stays a label.
const isCrossMarker = (text: string) => /^[.,;:]?[xX×+*][.,;:]?$/.test(text.trim());
const MIXED_CROSS = /^\d+[.,;:]?[xX×+*]$|^[xX×+*][.,;:]?\d+$/;

export type VlmHints = {
  kind?: BoardKind;
  title?: string;
  subject?: string;
  xName?: string | null;
  yName?: string | null;
  summaryId?: string;
  insightsId?: string[];
};

const DECIMAL_LOOKALIKE = /^[oO0][.,]?[fFsSbB5lI12]$/;

// Cues written beside a drawing decide its General-STEM kind offline: the words
// and units a student puts on a circuit, a solid, or a measured shape.
const CIRCUIT_WORD_RE = /\b(?:rangkaian|resistor|lampu|saklar|baterai|kapasitor|induktor|seri|paralel|ohm|volt|ampere)\b/i;
const CIRCUIT_SYMBOL_RE = /Ω/;
const CIRCUIT_ASSIGN_RE = /\b[VRI]\s*=\s*\d+(?:[.,]\d+)?\s*(?:V|A|Ω|ohm|mA|kΩ)\b/i;
const CIRCUIT_READING_RE = /\b\d+(?:[.,]\d+)?\s*(?:V|A|Ω|kΩ|mA|ohm|volt|ampere)\b/i;
const GEOMETRY_CUE_RE = /\b(?:cm|mm|km|luas|keliling|alas|tinggi|jari-jari|diameter|sisi|sudut|hipotenusa|segitiga|persegi|lingkaran|trapesium|jajar genjang|belah ketupat|layang-layang)\b|[°]/i;
const SOLID_CUE_RE = /\b(?:kubus|balok|prisma|limas|tabung|kerucut|bola|volume|luas permukaan|rusuk)\b/i;

// A link that runs on the diagonal: the cue that a drawing hints at a solid.
function isOblique(from: Point, to: Point): boolean {
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  return len > 0 && Math.abs(to.x - from.x) > len * 0.2 && Math.abs(to.y - from.y) > len * 0.2;
}

// The kind of a board read without a model: ink and words together, in the
// order a student would recognise them.
function offlineKind(input: {
  axes: boolean;
  shapes: { name: string }[];
  links: number;
  curves: number;
  oblique: number;
  straight: number;
  readable: string[];
  formula: boolean;
}): BoardKind {
  if (input.axes) return "graph";
  const text = input.readable.join(" ");
  const names = input.shapes.map((s) => s.name);
  const some = (test: (name: string) => boolean) => names.some(test);
  const circuit =
    CIRCUIT_WORD_RE.test(text) ||
    CIRCUIT_SYMBOL_RE.test(text) ||
    CIRCUIT_ASSIGN_RE.test(text) ||
    (CIRCUIT_READING_RE.test(text) && names.length + input.links >= 2);
  if (circuit) return "circuit";
  const hasRect = some((n) => n.startsWith("persegi"));
  const hasTriangle = some((n) => n.startsWith("segitiga"));
  const hasEllipse = some((n) => n === "elips");
  const hasCircle = some((n) => n === "lingkaran");
  const solid =
    SOLID_CUE_RE.test(text) ||
    (names.length >= 1 &&
      ((hasRect && input.oblique >= 2) || (hasEllipse && input.oblique >= 2) || (hasCircle && hasEllipse) || (hasTriangle && input.oblique >= 2)));
  if (solid) return "3d_solid";
  if (names.length >= 1 && GEOMETRY_CUE_RE.test(text)) return "2d_geometry";
  if (!names.length && !input.curves && input.straight <= 3 && input.formula) return "formula";
  if (names.length >= 2) return "flowchart";
  return "diagram";
}

export function buildBoard(ink: Ink, texts: Text[], vlmHints?: VlmHints): Board {
  const { width: w, height: h } = ink;
  const diagonal = Math.hypot(w, h);
  const nx = (x: number) => Math.round((x / w) * 1000);
  const ny = (y: number) => Math.round((y / h) * 1000);
  const np = (p: Point) => ({ x: nx(p.x), y: ny(p.y) });
  const box = (r: Rect) => ({ x: nx(r.x + r.w / 2), y: ny(r.y + r.h / 2), w: nx(r.w), h: ny(r.h) });

  const heading = (from: Point, to: Point) => Math.atan2(to.y - from.y, to.x - from.x);
  const bend = (a: number, b: number) => Math.abs(((a - b + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);

  // Axes: the horizontal and vertical pair that meet, at a corner (an L) or
  // crossing (a +, origin in the middle), preferring the pair whose shorter
  // line is longest. A longer line elsewhere, such as the board's own edge,
  // must not stop two lines that do meet from being axes.
  let axes: { x: Segment; y: Segment } | null = null;
  let axesScore = 0;
  // How far apart two lines stay: 0 when they touch or cross.
  const apart = (x: Segment, y: Segment) => {
    const cx = (y.a.x + y.b.x) / 2;
    const cy = (x.a.y + x.b.y) / 2;
    const beyond = (v: number, a: number, b: number) => Math.max(0, Math.min(a, b) - v, v - Math.max(a, b));
    return Math.hypot(beyond(cx, x.a.x, x.b.x), beyond(cy, y.a.y, y.b.y));
  };
  for (const x of ink.horizontal) {
    for (const y of ink.vertical) {
      const score = Math.min(length(x), length(y));
      if (apart(x, y) < diagonal * 0.06 && score > axesScore) {
        axes = { x, y };
        axesScore = score;
      }
    }
  }

  // A boxy drawing's wires meet at right angles and can pass for a pair of axes.
  // They are axes only when the page also carries a traced curve or a numeric
  // scale; otherwise the pair is two ordinary links (a circuit loop, a diagram).
  if (axes) {
    const reach = diagonal * SCALE_REACH;
    const curved = ink.strokes.filter((s) => !s.straight).length;
    const tokens = (scaleOf(axes.x, texts, reach)?.numbers.length ?? 0) + (scaleOf(axes.y, texts, reach)?.numbers.length ?? 0);
    const cue = texts.some((t) => t.confidence >= SURE && (CIRCUIT_WORD_RE.test(t.text) || CIRCUIT_SYMBOL_RE.test(t.text) || CIRCUIT_ASSIGN_RE.test(t.text)));
    if (!curved && !tokens && (ink.shapes.length >= 2 || cue)) axes = null;
  }

  // A hand lifts before an axis's far end, leaving a collinear stub a little
  // on: it is the same shaft, so the axis runs to the outermost end and the
  // stub is not read as a line of its own.
  const joined = new Set<Segment>();
  if (axes) {
    const slack = Math.max(4, diagonal * 0.008);
    // A stub belongs to this shaft only when it starts near where the shaft
    // already reaches. Collinear ink on the far side of the board is a different
    // line, not a continuation, so it must not stretch the axis across the page.
    const maxAlongGap = diagonal * 0.12;
    const alongAxis = (main: Segment, pool: Segment[]): Segment => {
      const len = length(main) || 1;
      const ux = (main.b.x - main.a.x) / len;
      const uy = (main.b.y - main.a.y) / len;
      const dir = Math.atan2(uy, ux);
      const along = (p: Point) => (p.x - main.a.x) * ux + (p.y - main.a.y) * uy;
      const across = (p: Point) => Math.abs(-(p.x - main.a.x) * uy + (p.y - main.a.y) * ux);
      let low = 0;
      let high = len;
      const merged: Segment[] = [];
      for (const s of pool) {
        if (s === main) continue;
        const other = length(s) || 1;
        if (across(s.a) > slack || across(s.b) > slack) continue;
        if (bend(dir, Math.atan2((s.b.y - s.a.y) / other, (s.b.x - s.a.x) / other)) >= Math.PI / 36) continue;
        const sLow = Math.min(along(s.a), along(s.b));
        const sHigh = Math.max(along(s.a), along(s.b));
        if (sHigh < low - maxAlongGap || sLow > high + maxAlongGap) continue;
        merged.push(s);
        low = Math.min(low, sLow);
        high = Math.max(high, sHigh);
      }
      if (!merged.length) return main;
      joined.add(main);
      merged.forEach((s) => joined.add(s));
      return {
        a: { x: main.a.x + ux * low, y: main.a.y + uy * low },
        b: { x: main.a.x + ux * high, y: main.a.y + uy * high },
      };
    };
    axes = { x: alongAxis(axes.x, ink.horizontal), y: alongAxis(axes.y, ink.vertical) };
  }

  // A hand stops a shaft at its last tick and writes the next number past the
  // end of the line. A number in the shaft's own row that projects just past an
  // end, within 0.16 of the diagonal, lengthens the shaft to it, so no tick is
  // left floating past the axis; a number further off pulls nothing.
  if (axes) {
    const reach = diagonal * SCALE_REACH;
    const stretch = diagonal * 0.16;
    const middle = (values: number[]) => values.sort((p, q) => p - q)[values.length >> 1]!;
    const byTicks = (axis: Segment): Segment => {
      const len = length(axis) || 1;
      const ux = (axis.b.x - axis.a.x) / len;
      const uy = (axis.b.y - axis.a.y) / len;
      const along = (p: Point) => (p.x - axis.a.x) * ux + (p.y - axis.a.y) * uy;
      const across = (p: Point) => -(p.x - axis.a.x) * uy + (p.y - axis.a.y) * ux;
      // Ticks beside the shaft, and the row of those already on it.
      const numbers = texts.filter((t) => NUMBER.test(t.text.trim()) && Math.abs(across(centre(t.rect))) <= reach);
      const onShaft = numbers.filter((t) => along(centre(t.rect)) >= 0 && along(centre(t.rect)) <= len);
      if (onShaft.length < 2) return axis;
      const row = middle(onShaft.map((t) => across(centre(t.rect))));
      const size = middle(onShaft.map((t) => t.rect.h));
      const ticks = numbers.filter((t) => Math.abs(across(centre(t.rect)) - row) <= size * 1.3);
      const positions = ticks.map((t) => along(centre(t.rect)));
      const past = positions.filter((p) => p > len && p - len <= stretch);
      const before = positions.filter((p) => p < 0 && -p <= stretch);
      if (!past.length && !before.length) return axis;
      const close = diagonal * 0.01;
      const fold = (p: Point): Point => ({ x: Math.min(w, Math.max(0, p.x)), y: Math.min(h, Math.max(0, p.y)) });
      return {
        a: before.length ? fold({ x: axis.a.x + ux * (Math.min(...before) - close), y: axis.a.y + uy * (Math.min(...before) - close) }) : axis.a,
        b: past.length ? fold({ x: axis.b.x + ux * (Math.max(...past) - len + close), y: axis.b.y + uy * (Math.max(...past) - len + close) }) : axis.b,
      };
    };
    axes = { x: byTicks(axes.x), y: byTicks(axes.y) };
  }

  const used = new Set<Text>();
  const nearestText = (p: Point, within: number, accept: (t: Text) => boolean) => {
    let best: Text | null = null;
    let bestDistance = within;
    for (const t of texts) {
      if (used.has(t) || !accept(t)) continue;
      const d = dist(p, centre(t.rect));
      if (d < bestDistance) {
        best = t;
        bestDistance = d;
      }
    }
    if (best) used.add(best);
    return best;
  };
  const sure = (t: Text) => t.confidence >= SURE;

  // Every word read clearly is in the summary, also the ones attached to a
  // part: an axis name, the writing in a box.
  const attached: string[] = [];
  const labels: BoardLabel[] = [];
  const label = (t: Text) => labels.push({ text: tidy(t.text), ...box(t.rect) });
  const lines: BoardLine[] = [];
  // Each axis's scale is spoken in full on its own, not as loose words.
  const onScale = new Set<Text>();
  const scales: string[] = [];
  const scaleNumbers = (axis: Segment) => (scaleOf(axis, texts, diagonal * SCALE_REACH)?.numbers ?? []).filter(sure);
  const scaleOn = (axis: Segment, name: string) => {
    const numbers = scaleNumbers(axis);
    numbers.forEach((t) => onScale.add(t));
    const values = spokenScale(numbers);
    if (values.length) scales.push(`Skala sumbu ${name}: ${values.join(", ")}.`);
    return { text: values.length > 1 ? `, skala ${values[0]} sampai ${values.at(-1)}` : "", numbers, values };
  };

  let calibration: BoardCalibration | undefined;
  let xScaleValues: string[] = [];
  let yScaleValues: string[] = [];
  if (axes) {
    const xScaleInfo = scaleOn(axes.x, "mendatar");
    const yScaleInfo = scaleOn(axes.y, "tegak");
    xScaleValues = xScaleInfo.values;
    yScaleValues = yScaleInfo.values;
    // An axis is usually named at its far end: right of the x axis, top of the y axis.
    const xEnd = axes.x.a.x > axes.x.b.x ? axes.x.a : axes.x.b;
    const yEnd = axes.y.a.y < axes.y.b.y ? axes.y.a : axes.y.b;
    // A name has letters; reject tick-column decimal garbles (e.g. "0.5" misread as "of")
    // and tokens sitting inside the numeric tick row beside the axis shaft.
    const xScaleMeta = scaleOf(axes.x, texts, diagonal * SCALE_REACH);
    const yScaleMeta = scaleOf(axes.y, texts, diagonal * SCALE_REACH);
    const inTickRow = (t: Text, meta: ReturnType<typeof scaleOf>, isY: boolean) => {
      if (!meta) return false;
      const c = centre(t.rect);
      const sameRow = Math.abs(meta.across(c) - meta.row) <= meta.size * 1.3;
      if (!sameRow) return false;
      return isY ? c.y >= yEnd.y - meta.size * 0.5 : c.x <= xEnd.x + meta.size * 0.5;
    };
    const namedFor = (meta: ReturnType<typeof scaleOf>, isY: boolean) => (t: Text) => {
      const trimmed = t.text.trim();
      if (!sure(t) || !/\p{L}/u.test(trimmed)) return false;
      if (DECIMAL_LOOKALIKE.test(trimmed)) return false;
      if (inTickRow(t, meta, isY)) return false;
      return true;
    };
    const xNameTok = vlmHints?.xName === null ? null : nearestText(xEnd, diagonal * 0.15, namedFor(xScaleMeta, false));
    const yNameTok = vlmHints?.yName === null ? null : nearestText(yEnd, diagonal * 0.15, namedFor(yScaleMeta, true));
    const xNameText = vlmHints?.xName === null ? "" : (vlmHints?.xName?.trim() || (xNameTok ? tidy(xNameTok.text) : ""));
    const yNameText = vlmHints?.yName === null ? "" : (vlmHints?.yName?.trim() || (yNameTok ? tidy(yNameTok.text) : ""));
    const xName = xNameTok;
    const yName = yNameTok;
    for (const name of [xName, yName]) {
      if (!name) continue;
      attached.push(tidy(name.text));
      label(name);
    }
    lines.push({
      id: "x",
      label: `Sumbu mendatar${xNameText ? `, ${xNameText}` : ""}${xScaleInfo.text}`,
      role: "axis",
      points: [np(axes.x.a), np(axes.x.b)],
      keywords: ["sumbu x", "mendatar", ...(xNameText ? [xNameText.toLowerCase()] : [])],
    });
    lines.push({
      id: "y",
      label: `Sumbu tegak${yNameText ? `, ${yNameText}` : ""}${yScaleInfo.text}`,
      role: "axis",
      points: [np(axes.y.a), np(axes.y.b)],
      keywords: ["sumbu y", "tegak", ...(yNameText ? [yNameText.toLowerCase()] : [])],
    });

    const xUnit = { a: axes.x.a, ux: (axes.x.b.x - axes.x.a.x) / (length(axes.x) || 1), uy: (axes.x.b.y - axes.x.a.y) / (length(axes.x) || 1) };
    const yUnit = { a: axes.y.a, ux: (axes.y.b.x - axes.y.a.x) / (length(axes.y) || 1), uy: (axes.y.b.y - axes.y.a.y) / (length(axes.y) || 1) };
    const origin = meeting(xUnit, yUnit);
    const xCal = fitAxisScale(axes.x, xScaleInfo.numbers, np, origin);
    const yCal = fitAxisScale(axes.y, yScaleInfo.numbers, np, origin);
    if (xCal || yCal) {
      calibration = {
        ...(xCal ? { x: xCal } : {}),
        ...(yCal ? { y: yCal } : {}),
        ...(xNameText ? { xName: xNameText } : {}),
        ...(yNameText ? { yName: yNameText } : {}),
      };
    }
  }

  // With axes found, the graph lives between them. Lines and strokes entirely
  // outside are noise: the board's frame, a monitor bezel, moire from a
  // photographed screen. Text outside is kept, since axis names sit there.
  const ends = axes ? [axes.x.a, axes.x.b, axes.y.a, axes.y.b] : [];
  const margin = diagonal * 0.05;
  const inGraph = (points: Point[]) =>
    !axes ||
    points.some(
      (p) =>
        p.x >= Math.min(...ends.map((e) => e.x)) - margin &&
        p.x <= Math.max(...ends.map((e) => e.x)) + margin &&
        p.y >= Math.min(...ends.map((e) => e.y)) - margin &&
        p.y <= Math.max(...ends.map((e) => e.y)) + margin,
    );
  const strokes = ink.strokes.filter((s) => inGraph(s.points)).map((s) => ({ ...s, points: [...s.points] }));

  // A nearly flat stretch of a curve can pass for a straight line: the tails of
  // y = 1/x along its asymptote. A line, not an axis, that carries on from a
  // curve's end in the same direction is part of that curve.
  const carriesOn = (curve: Point[], line: Segment) => {
    const end = curve.at(-1)!;
    const out = heading(curve.at(-2)!, end);
    const [near, far] = dist(end, line.a) < dist(end, line.b) ? [line.a, line.b] : [line.b, line.a];
    // The line may start a little behind the curve's end, overlapping it.
    const overlapping = dist(end, near) < diagonal * 0.02;
    return dist(end, near) < diagonal * 0.1 && bend(out, heading(near, far)) < Math.PI / 6 && (overlapping || bend(out, heading(end, near)) < Math.PI / 6);
  };
  const lineSegments = [...ink.horizontal, ...ink.vertical].filter((s) => s !== axes?.x && s !== axes?.y && !joined.has(s) && inGraph([s.a, s.b]));
  const others = lineSegments.filter((line) => {
    for (const curve of strokes.filter((c) => !c.straight)) {
      if (carriesOn(curve.points, line)) {
        curve.points.push(...(dist(curve.points.at(-1)!, line.a) < dist(curve.points.at(-1)!, line.b) ? [line.a, line.b] : [line.b, line.a]));
        return false;
      }
      const reversed = [...curve.points].reverse();
      if (carriesOn(reversed, line)) {
        curve.points.unshift(...(dist(reversed.at(-1)!, line.a) < dist(reversed.at(-1)!, line.b) ? [line.b, line.a] : [line.a, line.b]));
        return false;
      }
    }
    return true;
  });
  others.forEach((s, i) => {
    lines.push({ id: `g${i + 1}`, label: "Garis lurus", role: "link", points: [np(s.a), np(s.b)], keywords: ["garis"] });
  });

  const curves = strokes.filter((s) => !s.straight);
  // Smooth raw skeleton polylines and pre-compute extrema for interpretation.
  const curveInsights: { points: Point[]; trendText: string; peak?: Point; valley?: Point }[] = [];
  const interpretations: string[] = [];
  curves.forEach((s, i) => {
    const smooth = smoothPolyline(s.points, 2);
    const name = curves.length > 1 ? `Kurva ${count(i + 1)}` : "Kurva";
    const trendText = trend(smooth, h * 0.04);
    const highest = smooth.reduce((best, p) => (p.y < best.y ? p : best), smooth[0]!);
    const lowest = smooth.reduce((best, p) => (p.y > best.y ? p : best), smooth[0]!);
    const peak = trendText.includes("naik lalu turun") ? highest : undefined;
    const valley = trendText.includes("turun lalu naik") ? lowest : undefined;
    curveInsights.push({ points: smooth, trendText, peak, valley });

    const bothCalibrated = !!(calibration?.x && calibration?.y);
    let extra = "";
    if (bothCalibrated && peak) {
      const pNorm = np(peak);
      const coordText = formatCoordinate(calibration, pNorm.x, pNorm.y);
      if (coordText) {
        extra = `, puncak di ${coordText}`;
        interpretations.push(`${name} ${trendText}, mencapai puncak di sekitar ${coordText}.`);
      }
    } else if (bothCalibrated && valley) {
      const vNorm = np(valley);
      const coordText = formatCoordinate(calibration, vNorm.x, vNorm.y);
      if (coordText) {
        extra = `, titik terendah di ${coordText}`;
        interpretations.push(`${name} ${trendText}, mencapai titik terendah di sekitar ${coordText}.`);
      }
    } else if (bothCalibrated && trendText !== "datar") {
      const walk = s.points[0]!.x <= s.points.at(-1)!.x ? s.points : [...s.points].reverse();
      const startNorm = np(walk[0]!);
      const endNorm = np(walk.at(-1)!);
      const startTxt = formatCoordinate(calibration, startNorm.x, startNorm.y);
      const endTxt = formatCoordinate(calibration, endNorm.x, endNorm.y);
      if (startTxt && endTxt) interpretations.push(`${name} ${trendText}, dari ${startTxt} hingga ${endTxt}.`);
    }

    lines.push({
      id: `k${i + 1}`,
      label: `${name}, ${trendText}${extra}`,
      role: "curve",
      points: smooth.map(np),
      keywords: ["kurva", "garis lengkung", "grafik", ...(curves.length > 1 ? [name.toLowerCase()] : [])],
    });
  });
  strokes
    .filter((s) => s.straight)
    .forEach((s, i) => {
      lines.push({ id: `s${i + 1}`, label: "Garis", role: "link", points: s.points.map(np), keywords: ["garis"] });
    });
  // A line drawn with a ruler is one straight stroke, so a linear graph has no
  // traced curve at all. When the board carries no curve, the non-axis straight
  // lines are the graph: read them against the scales as y = mx + c.
  if (!curves.length) {
    const rulerLines: Point[][] = [];
    for (const s of others) rulerLines.push([s.a, s.b]);
    for (const s of strokes.filter((s) => s.straight)) rulerLines.push(s.points);
    for (const raw of rulerLines) {
      const pts = raw[0]!.x <= raw.at(-1)!.x ? raw : [...raw].reverse();
      if (Math.abs(pts.at(-1)!.x - pts[0]!.x) < diagonal * 0.02) continue;
      const smooth = smoothPolyline(pts, 2);
      const rise = pts[0]!.y - pts.at(-1)!.y; // positive = rising on the paper
      const trendText = Math.abs(rise) < h * 0.02 ? "datar" : rise > 0 ? "naik" : "turun";
      curveInsights.push({ points: smooth, trendText });
    }
  }

  const marks: BoardMark[] = [];

  ink.shapes.forEach((r, i) => {
    const inside = readingOrder(texts).filter((t) => !used.has(t) && sure(t) && r.x <= centre(t.rect).x && centre(t.rect).x <= r.x + r.w && r.y <= centre(t.rect).y && centre(t.rect).y <= r.y + r.h);
    for (const t of inside) {
      used.add(t);
      label(t);
    }
    const words = inside.map((t) => tidy(t.text)).join(" ");
    if (words) attached.push(words);
    // A measurement is written beside the side it measures, outside the shape.
    // Inside text is what the shape says; a nearby short number or label is a
    // dimension of it, so it belongs to the shape instead of floating free.
    const edgeGap = (t: Text) => {
      const c = centre(t.rect);
      const dx = Math.max(r.x - c.x, 0, c.x - (r.x + r.w));
      const dy = Math.max(r.y - c.y, 0, c.y - (r.y + r.h));
      return Math.hypot(dx, dy);
    };
    const near = readingOrder(texts).filter(
      (t) => !used.has(t) && sure(t) && !onScale.has(t) && t.text.trim().length <= 12 && /\d/.test(t.text) && edgeGap(t) <= diagonal * 0.05,
    );
    for (const t of near) {
      used.add(t);
      attached.push(tidy(t.text));
    }
    const name = r.name[0]!.toUpperCase() + r.name.slice(1);
    marks.push({
      id: `b${i + 1}`,
      label: words || name,
      spoken: words ? `${name}: ${words}` : `${name} tanpa tulisan terbaca`,
      kind: "shape",
      shape: { name: r.name, outline: r.outline.map(np) },
      ...box(r),
      // "Kotak" is what a lecturer says for any box in a diagram.
      keywords: [
        r.name,
        ...(r.name.startsWith("persegi") ? ["kotak"] : []),
        ...(r.name === "lingkaran" ? ["bulatan"] : []),
        ...(words ? [words.toLowerCase()] : []),
        ...near.map((t) => tidy(t.text).toLowerCase()),
      ],
    });
  });

  const curvePoints = [...curves.map((s) => s.points), ...curveInsights.slice(curves.length).map((c) => c.points)];
  const peakPoints = curveInsights.flatMap((c) => (c.peak ? [c.peak] : []));
  const valleyPoints = curveInsights.flatMap((c) => (c.valley ? [c.valley] : []));
  const said: string[] = [];
  const primaryCurve = curveInsights[0];
  const primaryWalk = primaryCurve ? (primaryCurve.points[0]!.x <= primaryCurve.points.at(-1)!.x ? primaryCurve.points : [...primaryCurve.points].reverse()) : [];
  const plottedPoints: PlottedInput[] = [];
  const pointPlaces: Point[] = [];
  let autoPointIndex = 0;

  const snapToCurve = (p: Point): Point => {
    let best = p;
    let bestD = Infinity;
    for (const pts of curvePoints) {
      const q = closestPointOnPolyline(p, pts);
      const d = dist(p, q);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
    return best;
  };

  readingOrder(texts)
    .filter((t) => !used.has(t))
    .forEach((t, i) => {
      const text = tidy(t.text);
      const mid = centre(t.rect);
      const curveDistance = curvePoints.reduce((best, points) => Math.min(best, distanceToPolyline(mid, points)), Infinity);
      const nearCurve = curveDistance < diagonal * 0.06;
      // A digit glued to a cross ("4x") is a marker only when it sits on the
      // stroke, so a scale label written beside the axis is never swallowed.
      const onStroke = curveDistance < diagonal * 0.03;
      const crossOnCurve = !onScale.has(t) && (isCrossMarker(text) ? nearCurve : onStroke && MIXED_CROSS.test(text));
      const point = (sure(t) && isShortName(text) && nearCurve && !onScale.has(t)) || crossOnCurve;
      if (sure(t) && !onScale.has(t) && !crossOnCurve) said.push(text);

      if (point) {
        const snapped = snapToCurve(mid);
        pointPlaces.push(snapped);
        const norm = np(snapped);
        const isPeak = peakPoints.some((p) => dist(snapped, p) < diagonal * 0.06);
        const isValley = !isPeak && valleyPoints.some((p) => dist(snapped, p) < diagonal * 0.06);
        const displayLabel = crossOnCurve ? `P${++autoPointIndex}` : text;
        const spokenBase = crossOnCurve ? `Titik ${autoPointIndex}` : `Titik ${text}`;
        const coord = boardCoordinate(calibration, norm.x, norm.y);
        const coordText = formatCoordinate(calibration, norm.x, norm.y);
        const phase = pointPhase(snapped, primaryWalk, isPeak, isValley, primaryCurve?.peak, primaryCurve?.valley);
        const roleNote = calibration || crossOnCurve ? (phase.spokenPhrase ? `, ${phase.spokenPhrase}` : "") : "";
        const spoken = `${spokenBase}${roleNote}${coordText ? `, di ${coordText}` : ""}`;
        const markRect = crossOnCurve ? { x: norm.x, y: norm.y, w: Math.max(40, nx(t.rect.w)), h: Math.max(40, ny(t.rect.h)) } : { ...box(t.rect), x: norm.x, y: norm.y };
        plottedPoints.push({ id: `t${i + 1}`, label: displayLabel, spokenName: spokenBase, at: snapped, norm, coordText, isPeak, isValley });
        marks.push({
          id: `t${i + 1}`,
          label: displayLabel,
          spoken,
          kind: "point",
          ...(coord ? { coordinate: coord } : {}),
          ...markRect,
          keywords: [
            spokenBase.toLowerCase(),
            displayLabel.toLowerCase(),
            ...(isPeak ? ["puncak", "maksimum", "tertinggi"] : []),
            ...(isValley ? ["lembah", "minimum", "terendah"] : []),
          ],
        });
        return;
      }

      marks.push({
        id: `t${i + 1}`,
        label: text,
        spoken: !sure(t) ? "Tulisan tidak terbaca" : text,
        kind: "text",
        ...box(t.rect),
        keywords: sure(t) ? [text.toLowerCase()] : [],
        ...(sure(t) ? {} : { uncertain: true }),
      });
    });

  // Also promote cross ("X") markers detected directly on curves by ink.ts when
  // OCR did not read them (common when an "X" sits right on the curve stroke).
  const detectedMarkers = [...(ink.markers ?? [])]
    .filter((m) => inGraph([m]) && !pointPlaces.some((p) => dist(p, m) < diagonal * 0.03))
    .sort((a, b) => a.x - b.x);
  detectedMarkers.forEach((m, idx) => {
    const snapped = snapToCurve(m);
    const norm = np(snapped);
    const isPeak = peakPoints.some((p) => dist(snapped, p) < diagonal * 0.06);
    const isValley = !isPeak && valleyPoints.some((p) => dist(snapped, p) < diagonal * 0.06);
    const num = ++autoPointIndex;
    const displayLabel = `P${num}`;
    const spokenBase = `Titik ${num}`;
    const coord = boardCoordinate(calibration, norm.x, norm.y);
    const coordText = formatCoordinate(calibration, norm.x, norm.y);
    const phase = pointPhase(snapped, primaryWalk, isPeak, isValley, primaryCurve?.peak, primaryCurve?.valley);
    const roleNote = phase.spokenPhrase ? `, ${phase.spokenPhrase}` : "";
    const spoken = `${spokenBase}${roleNote}${coordText ? `, di ${coordText}` : ""}`;
    plottedPoints.push({ id: `p${idx + 1}`, label: displayLabel, spokenName: spokenBase, at: snapped, norm, coordText, isPeak, isValley });
    marks.push({
      id: `p${idx + 1}`,
      label: displayLabel,
      spoken,
      kind: "point",
      ...(coord ? { coordinate: coord } : {}),
      x: norm.x,
      y: norm.y,
      w: 50,
      h: 50,
      keywords: [
        spokenBase.toLowerCase(),
        displayLabel.toLowerCase(),
        ...(isPeak ? ["puncak", "maksimum", "tertinggi"] : []),
        ...(isValley ? ["lembah", "minimum", "terendah"] : []),
      ],
    });
  });

  if (plottedPoints.length && calibration?.x && calibration?.y) {
    const ordered = [...plottedPoints].sort((a, b) => a.norm.x - b.norm.x);
    const list = ordered
      .filter((p) => p.coordText)
      .slice(0, 6)
      .map((p) => `${p.spokenName} di ${p.coordText}${p.isPeak ? " (puncak)" : ""}`);
    if (list.length) interpretations.push(`Ada ${count(list.length)} titik pada kurva: ${list.join("; ")}.`);
  }

  const unsure = texts.filter((t) => !sure(t)).length;
  const readable = [...attached, ...said];
  const straightCount = others.length + strokes.filter((s) => s.straight).length;
  const shapeNames = [...new Set(ink.shapes.map((r) => r.name))];
  const hasFormulaText = readable.some((t) => FORMULA_RE.test(t));
  const kind: BoardKind = offlineKind({
    axes: Boolean(axes),
    shapes: ink.shapes,
    links: lines.filter((line) => line.role === "link").length,
    curves: curves.length,
    oblique: strokes.filter((s) => s.straight && s.points.length >= 2 && isOblique(s.points[0]!, s.points.at(-1)!)).length,
    straight: straightCount,
    readable,
    formula: hasFormulaText,
  });
  // The model can name a kind the ink alone cannot: a solid drawn as one
  // square, a circuit drawn as two boxes. It wins, so a circuit never speaks
  // as a flowchart and a solid never as a flat drawing.
  const finalKind: BoardKind = vlmHints?.kind ?? kind;
  const parts = [
    axes ? "dua sumbu" : "",
    curves.length ? `${count(curves.length)} kurva` : "",
    ...shapeNames.map((name) => `${count(ink.shapes.filter((r) => r.name === name).length)} ${name}`),
    straightCount ? `${count(straightCount)} garis lurus` : "",
  ].filter(Boolean);
  const title =
    finalKind === "graph"
      ? "Grafik"
      : finalKind === "flowchart"
        ? shapeNames.length && shapeNames.every((n) => n.startsWith("persegi"))
          ? "Diagram dengan kotak"
          : "Diagram dengan bentuk"
        : finalKind === "formula"
          ? "Rumus di papan"
          : finalKind === "3d_solid" || finalKind === "2d_geometry" || finalKind === "circuit"
            ? STEM_KIND_LABEL[finalKind]
            : "Gambar di papan";
  const found = lines.length + marks.length > 0 || Boolean(vlmHints?.summaryId || vlmHints?.insightsId?.length);

  const baseAnalysis: BoardAnalysis | undefined =
    finalKind === "graph" && curveInsights.length
      ? analyzeGraph({ curves: curveInsights, calibration, plottedPoints, xScaleValues, yScaleValues, np })
      : found
        ? analyzeGeneralBoard({ kind: finalKind, lines, marks, readableTexts: readable })
        : undefined;

  const finalTitle = vlmHints?.title?.trim() || title;

  const vlmLines = [
    ...(vlmHints?.summaryId ? [vlmHints.summaryId] : []),
    ...(vlmHints?.insightsId ?? []),
  ].filter((line, idx, arr) => line && arr.indexOf(line) === idx);
  const vlmShape = vlmHints?.subject?.trim() || (vlmHints?.title && vlmHints.kind !== "graph" ? vlmHints.title.trim() : "");

  const analysis: BoardAnalysis | undefined = baseAnalysis
    ? {
        ...baseAnalysis,
        ...(vlmHints?.kind ? { category: STEM_KIND_CATEGORY[vlmHints.kind] } : {}),
        ...(vlmShape ? { shape: vlmShape } : {}),
        ...(vlmLines.length
          ? {
              insights: [...vlmLines, ...baseAnalysis.insights.filter((line) => !vlmLines.includes(line))],
              spoken: `${vlmLines.join(" ")} ${baseAnalysis.spoken}`.trim(),
            }
          : {}),
      }
    : vlmLines.length || vlmShape
      ? {
          category: vlmHints?.kind ? STEM_KIND_CATEGORY[vlmHints.kind] : "diagram",
          shape: vlmShape || finalTitle,
          trend: "umum",
          segments: [],
          points: [],
          insights: vlmLines.length ? vlmLines : [vlmShape || finalTitle],
          spoken: vlmLines.join(" ") || vlmShape || finalTitle,
        }
      : undefined;

  const interpretationText =
    vlmHints?.summaryId
      ? vlmHints.summaryId
      : analysis && calibration?.x && calibration?.y
        ? analysis.spoken
        : interpretations.join(" ");

  // A title the model chose is said with the kind it stands for ("Kubus 3D
  // (bangun ruang tiga dimensi)"), but a title already naming its kind is not
  // repeated ("Grafik", not "Grafik (grafik dengan sumbu)").
  const titleLead =
    vlmHints?.kind && finalTitle !== STEM_KIND_LABEL[finalKind]
      ? `${finalTitle} (${STEM_KIND_SPOKEN[finalKind]}).`
      : `${finalTitle}.`;

  return {
    found,
    hint: found ? "" : "Tidak ada gambar yang terbaca. Dekatkan atau luruskan ponsel ke papan.",
    kind: finalKind,
    title: finalTitle,
    summary: found
      ? `${titleLead} ${parts.length ? `Ada ${parts.join(", ")}.` : ""} ${interpretationText} ${scales.join(" ")} ${readable.length ? `Tulisan terbaca: ${readable.slice(0, 8).join(", ")}.` : scales.length ? "" : "Tidak ada tulisan yang terbaca."}`.replace(/\s+/g, " ").trim()
      : "",
    uncertain: unsure ? `Ada ${count(unsure)} tulisan yang tidak terbaca dengan yakin.` : "",
    lines,
    marks,
    labels,
    ...(calibration ? { calibration } : {}),
    ...(analysis ? { analysis } : {}),
  };
}


export type VlmRefinementInput = VlmHints & {
  xTicks?: string[];
  yTicks?: string[];
  ocrFixes?: Record<string, string>;
};

// Patches raw OCR texts with VLM-verified scale/label fixes and rebuilds the
// Board cleanly in <5ms so the vector canvas itself upgrades live.
export function applyVlmRefinement(ink: Ink, texts: Text[], refinement: VlmRefinementInput): Board {
  const patched: Text[] = texts.map((t) => ({ ...t, rect: { ...t.rect } }));
  const fixes = refinement.ocrFixes ?? {};
  for (const t of patched) {
    const raw = t.text.trim();
    const fixed = fixes[raw] ?? fixes[raw.toLowerCase()];
    if (fixed && fixed.trim()) {
      t.text = fixed.trim();
      t.confidence = Math.max(t.confidence, 0.85);
    }
  }

  // Also align positional xTicks / yTicks onto detected axis tick slots when counts match.
  const diagonal = Math.hypot(ink.width, ink.height);
  const reach = diagonal * SCALE_REACH;
  const xAxis = ink.horizontal[0];
  const yAxis = ink.vertical[0];

  if (yAxis && refinement.yTicks?.length) {
    const yScale = scaleOf(yAxis, patched, reach);
    if (yScale) {
      // Collect all tokens in the Y tick column (including non-numeric garbles like "of"), sorted bottom-to-top.
      const col = patched
        .filter((t) => Math.abs(yScale.across(centre(t.rect)) - yScale.row) <= yScale.size * 1.4)
        .sort((a, b) => centre(b.rect).y - centre(a.rect).y);
      if (col.length === refinement.yTicks.length && refinement.yTicks.every((v) => NUMBER.test(v.trim()))) {
        col.forEach((t, i) => {
          t.text = refinement.yTicks![i]!.trim();
          t.confidence = Math.max(t.confidence, 0.85);
        });
      }
    }
  }

  if (xAxis && refinement.xTicks?.length) {
    const xScale = scaleOf(xAxis, patched, reach);
    if (xScale) {
      const row = patched
        .filter((t) => Math.abs(xScale.across(centre(t.rect)) - xScale.row) <= xScale.size * 1.4)
        .sort((a, b) => centre(a.rect).x - centre(b.rect).x);
      if (row.length === refinement.xTicks.length && refinement.xTicks.every((v) => NUMBER.test(v.trim()))) {
        row.forEach((t, i) => {
          t.text = refinement.xTicks![i]!.trim();
          t.confidence = Math.max(t.confidence, 0.85);
        });
      }
    }
  }

  return buildBoard(ink, patched, refinement);
}
