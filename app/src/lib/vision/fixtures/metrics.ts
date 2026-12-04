// Pure metrics for the Stage 4 benchmark. Every helper takes a finished Board
// and the fixture's ground truth: no pixels, no native modules, no AI.

import { boardCoordinate, type Board, type BoardLine, type Point } from "../../board";
import type { FixtureTruth, LegKind, Rect, TruthPoint } from "./scene";

const DIAGONAL = Math.SQRT2 * 1000;
const TICK_TOLERANCE = 0.5;
const CURVE_TOLERANCE = DIAGONAL * 0.025;
const VERTEX_TOLERANCE = DIAGONAL * 0.01;

export function iou(a: Rect, b: Rect): number {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.w, b.x + b.w);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  const overlap = Math.max(0, right - left) * Math.max(0, bottom - top);
  const union = a.w * a.h + b.w * b.h - overlap;
  return union > 0 ? overlap / union : 0;
}

export function surfaceIoU(predicted: Rect | undefined, truth: Rect | undefined): number {
  return predicted && truth ? iou(predicted, truth) : 0;
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /^[a-z0-9]$/.test(ch);
}

function wholeWord(hay: string, word: string): boolean {
  let at = hay.indexOf(word);
  while (at >= 0) {
    const before = at > 0 ? hay[at - 1] : " ";
    const after = at + word.length < hay.length ? hay[at + word.length] : " ";
    if (!isWordChar(before) && !isWordChar(after)) return true;
    at = hay.indexOf(word, at + 1);
  }
  return false;
}

function wordPresent(hay: string, word: string): boolean {
  if (!word) return false;
  if (word.length <= 3) return wholeWord(hay, word);
  return hay.includes(word.length >= 5 ? word.slice(0, 5) : word);
}

// Every word the Board would show or speak, flattened so a leak anywhere is
// caught: summary, labels, mark speech, keywords, and the interpretation.
export function boardTexts(board: Board): string[] {
  const out: string[] = [board.title, board.summary, board.uncertain];
  for (const line of board.lines) out.push(line.label, ...line.keywords);
  for (const mark of board.marks) {
    out.push(mark.label, mark.spoken, ...mark.keywords);
    if (mark.shape) out.push(mark.shape.name);
  }
  for (const label of board.labels) out.push(label.text);
  if (board.analysis) {
    out.push(board.analysis.shape, board.analysis.trend, ...(board.analysis.segments ?? []), ...board.analysis.insights, board.analysis.spoken);
    for (const point of board.analysis.points) out.push(point.label, point.spokenName, point.coordText, point.roleLabel);
  }
  return out.filter((text) => text.trim().length > 0);
}

const NUMERIC = /^\d+(?:[.,]\d+)?$/;
const URL_MARKERS = ["http://", "https://", "www.", ".com", ".org", ".net", ".id", ".io", "hackathon"];

// Chrome vocabulary that leaked into anything the app would say. Bare digits
// are exempt: a keyboard's 6/7/8 are indistinguishable from real tick values.
export function chromeLeakTexts(board: Board, truth: FixtureTruth): string[] {
  const hay = normalize(boardTexts(board).join(" \n "));
  const leaks: string[] = [];
  for (const token of truth.chromeTokens) {
    const normalized = normalize(token);
    if (!normalized || NUMERIC.test(normalized)) continue;
    const words = normalized.split(/[^a-z0-9@#$%]+/).filter(Boolean);
    if (words.some((word) => wordPresent(hay, word)) && !leaks.includes(token)) leaks.push(token);
  }
  const urlAlreadyCounted = leaks.some((token) => URL_MARKERS.some((marker) => normalize(token).includes(marker.replace(".", ""))));
  if (!urlAlreadyCounted && URL_MARKERS.some((marker) => hay.includes(marker))) leaks.push("url-like");
  return leaks;
}

export function chromeLeakCount(board: Board, truth: FixtureTruth): number {
  return chromeLeakTexts(board, truth).length;
}

export function chromeLeakRate(board: Board, truth: FixtureTruth): number {
  const checkable = truth.chromeTokens.filter((token) => !NUMERIC.test(normalize(token)));
  return checkable.length ? Math.min(1, chromeLeakCount(board, truth) / checkable.length) : 0;
}

export type TickScore = {
  precision: number;
  recall: number;
  matched: number;
  predicted: number;
  expected: number;
  falsePositives: number[];
  missed: number[];
};

export type AxisTick = { axis: "x" | "y"; value: number };

export function predictedYTicks(board: Board): number[] {
  const values = (board.calibration?.y?.ticks ?? []).map((tick) => tick.value).filter((value) => Number.isFinite(value));
  return [...new Set(values)];
}

// Every numeric tick on every calibrated axis. Expected fixtures describe Y
// values, so any numeric X tick (the real photo invented 50 and 0 there) is a
// fabricated tick. Y ticks are matched first so a real 50 is not lost to a fake 50.
export function predictedAxisTicks(board: Board): AxisTick[] {
  const out: AxisTick[] = [];
  for (const axis of ["y", "x"] as const) {
    for (const value of [...new Set((board.calibration?.[axis]?.ticks ?? []).map((tick) => tick.value))]) {
      if (Number.isFinite(value)) out.push({ axis, value });
    }
  }
  return out;
}

export function tickPrecisionRecall(board: Board, truth: FixtureTruth, tolerance = TICK_TOLERANCE): TickScore {
  const expected = [...new Set(truth.yTicks ?? [])].sort((a, b) => a - b);
  const predicted = predictedAxisTicks(board);
  const used = new Set<number>();
  const falsePositives: number[] = [];
  let matched = 0;
  for (const tick of predicted) {
    let best = -1;
    let bestDistance = Infinity;
    for (let i = 0; i < expected.length; i++) {
      if (used.has(i)) continue;
      const distance = Math.abs(expected[i]! - tick.value);
      if (distance <= tolerance && distance < bestDistance) {
        best = i;
        bestDistance = distance;
      }
    }
    if (best >= 0) {
      used.add(best);
      matched++;
    } else {
      falsePositives.push(tick.value);
    }
  }
  const missed = expected.filter((_, i) => !used.has(i));
  return {
    precision: predicted.length ? matched / predicted.length : expected.length ? 0 : 1,
    recall: expected.length ? matched / expected.length : 1,
    matched,
    predicted: predicted.length,
    expected: expected.length,
    falsePositives,
    missed,
  };
}

export function fabricatedTickValues(board: Board, truth: FixtureTruth, tolerance = TICK_TOLERANCE): number[] {
  return tickPrecisionRecall(board, truth, tolerance).falsePositives;
}

export function curveLines(board: Board): BoardLine[] {
  return board.lines.filter((line) => line.role === "curve" && line.points.length > 1);
}

export function curvePoints(board: Board): Point[] {
  return curveLines(board).flatMap((line) => line.points);
}

function simplify(points: Point[], epsilon: number): Point[] {
  if (points.length <= 2) return points.slice();
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const length = Math.hypot(dx, dy) || 1;
  let far = 0;
  let farDistance = -1;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]!;
    const distance = Math.abs((p.x - first.x) * dy - (p.y - first.y) * dx) / length;
    if (distance > farDistance) {
      far = i;
      farDistance = distance;
    }
  }
  if (farDistance <= epsilon) return [first, last];
  const left = simplify(points.slice(0, far + 1), epsilon);
  const right = simplify(points.slice(far), epsilon);
  return [...left.slice(0, -1), ...right];
}

export function curveVertices(board: Board, epsilon = 10): Point[] {
  return curveLines(board).flatMap((line) => simplify(line.points, epsilon));
}

function nearestPoint(points: Point[], target: Point): { point: Point; distance: number } | null {
  let best: Point | null = null;
  let bestDistance = Infinity;
  for (const point of points) {
    const distance = Math.hypot(point.x - target.x, point.y - target.y);
    if (distance < bestDistance) {
      best = point;
      bestDistance = distance;
    }
  }
  return best ? { point: best, distance: bestDistance } : null;
}

function truthPoints(truth: FixtureTruth): TruthPoint[] {
  return truth.series ?? [];
}

export function seriesAccuracy(board: Board, truth: FixtureTruth): number {
  const expected = truthPoints(truth);
  if (!expected.length) return 1;
  const curves = curveLines(board);
  if (!curves.length) return 0;
  let matched = 0;
  for (const point of expected) {
    let best: Point | null = null;
    let bestDistance = Infinity;
    for (const line of curves) {
      for (const candidate of line.points) {
        const distance = Math.hypot(candidate.x - point.x, candidate.y - point.y);
        if (distance < bestDistance) {
          best = candidate;
          bestDistance = distance;
        }
      }
    }
    if (!best || bestDistance > CURVE_TOLERANCE) continue;
    const coordinate = boardCoordinate(board.calibration, best.x, best.y);
    if (coordinate?.y !== undefined && Math.abs(coordinate.y - point.value) <= TICK_TOLERANCE) matched++;
  }
  return matched / expected.length;
}

export function vertexF1(board: Board, truth: FixtureTruth): number {
  const expected = truthPoints(truth);
  if (!expected.length) return 1;
  const predicted = curveVertices(board);
  if (!predicted.length) return 0;
  const used = new Set<number>();
  let matched = 0;
  for (const vertex of predicted) {
    const hit = nearestPoint(expected.map((point) => ({ x: point.x, y: point.y })), vertex);
    if (!hit || hit.distance > VERTEX_TOLERANCE) continue;
    const index = expected.findIndex((point) => point.x === hit.point.x && point.y === hit.point.y);
    if (index < 0 || used.has(index)) continue;
    const coordinate = boardCoordinate(board.calibration, vertex.x, vertex.y);
    if (coordinate?.y === undefined || Math.abs(coordinate.y - expected[index]!.value) > TICK_TOLERANCE) continue;
    used.add(index);
    matched++;
  }
  const precision = matched / predicted.length;
  const recall = matched / expected.length;
  return precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
}

function pointForX(curves: BoardLine[], x: number): Point | null {
  let best: Point | null = null;
  let bestDistance = Infinity;
  for (const line of curves) {
    for (const point of line.points) {
      const distance = Math.abs(point.x - x);
      if (distance < bestDistance) {
        best = point;
        bestDistance = distance;
      }
    }
  }
  return best && bestDistance <= VERTEX_TOLERANCE ? best : null;
}

export function legKindAccuracy(board: Board, truth: FixtureTruth): number {
  const expected = truthPoints(truth);
  const legs = truth.legs ?? [];
  if (!expected.length || !legs.length) return 1;
  const curves = curveLines(board);
  if (!curves.length) return 0;
  const yAt = expected.map((point) => pointForX(curves, point.x)?.y ?? null);
  let correct = 0;
  for (let i = 1; i < expected.length; i++) {
    const a = yAt[i - 1];
    const b = yAt[i];
    if (a === null || b === null) continue;
    const dy = b - a;
    const kind: LegKind = dy < -1.5 ? "naik" : dy > 1.5 ? "turun" : "datar";
    if (kind === legs[i - 1]) correct++;
  }
  return legs.length ? correct / legs.length : 1;
}

export function xSlotAccuracy(board: Board, truth: FixtureTruth): number {
  const expected = truth.xLabels ?? [];
  if (!expected.length) return 1;
  const hay = normalize(boardTexts(board).join(" "));
  let found = 0;
  for (const label of expected) {
    const normalized = normalize(label);
    if (normalized && wholeWord(hay, normalized)) found++;
  }
  return found / expected.length;
}

export function parabolaClaimed(board: Board): boolean {
  return boardTexts(board).some((text) => normalize(text).includes("parabola"));
}

export function noParabolaClaim(board: Board, truth: FixtureTruth): boolean {
  return truth.expectParabola ? true : !parabolaClaimed(board);
}

export type BenchmarkMetrics = {
  chromeLeak: number;
  chromeLeakRate: number;
  tickPrecision: number;
  tickRecall: number;
  matchedTicks: number;
  predictedTicks: number;
  fabricatedTicks: number[];
  seriesAccuracy: number;
  vertexF1: number;
  legKindAccuracy: number;
  xSlotAccuracy: number;
  parabolaClaimed: boolean;
  expectedPoints: number;
  predictedVertices: number;
  tableExact: boolean;
};

export function measure(board: Board, truth: FixtureTruth): BenchmarkMetrics {
  const ticks = tickPrecisionRecall(board, truth);
  const seriesScore = seriesAccuracy(board, truth);
  return {
    chromeLeak: chromeLeakCount(board, truth),
    chromeLeakRate: chromeLeakRate(board, truth),
    tickPrecision: ticks.precision,
    tickRecall: ticks.recall,
    matchedTicks: ticks.matched,
    predictedTicks: ticks.predicted,
    fabricatedTicks: ticks.falsePositives,
    seriesAccuracy: seriesScore,
    vertexF1: vertexF1(board, truth),
    legKindAccuracy: legKindAccuracy(board, truth),
    xSlotAccuracy: xSlotAccuracy(board, truth),
    parabolaClaimed: parabolaClaimed(board),
    expectedPoints: (truth.series ?? []).length,
    predictedVertices: curveVertices(board).length,
    tableExact: (truth.series ?? []).length ? seriesScore === 1 : true,
  };
}
