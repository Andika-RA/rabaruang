// Deterministic mathematical & semantic STEM interpretation engine.
// Smooths hand-drawn curve polylines and produces Vision-Model-grade Indonesian
// explanations for graphs, 2D/3D geometry, flowcharts, diagrams, and formulas
// with zero hallucination and 100% offline execution.

import { boardCoordinate, formatCoordinate, formatNumberId, type BoardAnalysis, type BoardAnalysisPoint, type BoardCalibration, type BoardKind, type BoardLine, type BoardMark, type Point } from "../board";

// Chaikin corner-cutting curve smoothing (preserves exact start & end points),
// turning jittery skeleton polylines into clean native vector curves.
export function smoothPolyline(points: Point[], iterations = 2): Point[] {
  if (points.length < 4 || iterations <= 0) return points;
  let pts = points;
  for (let iter = 0; iter < iterations; iter++) {
    const next: Point[] = [pts[0]!];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      if (i > 0) next.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y });
      if (i < pts.length - 2) next.push({ x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y });
    }
    next.push(pts[pts.length - 1]!);
    pts = next;
  }
  // Lightly decimate if overly dense so touch hit-testing and SVG paths stay fast.
  if (pts.length > 48) {
    const step = (pts.length - 1) / 40;
    const sampled: Point[] = [];
    for (let i = 0; i <= 40; i++) sampled.push(pts[Math.min(pts.length - 1, Math.round(i * step))]!);
    return sampled;
  }
  return pts;
}

// Computes R^2 of a straight-line fit y = m*x + b to test linearity.
function linearR2(pts: Point[]): number {
  if (pts.length < 3) return 1;
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p.x, 0) / n;
  const my = pts.reduce((s, p) => s + p.y, 0) / n;
  let ssxx = 0;
  let ssyy = 0;
  let ssxy = 0;
  for (const p of pts) {
    const dx = p.x - mx;
    const dy = p.y - my;
    ssxx += dx * dx;
    ssyy += dy * dy;
    ssxy += dx * dy;
  }
  if (ssxx < 1e-6 || ssyy < 1e-6) return 1;
  return (ssxy * ssxy) / (ssxx * ssyy);
}

// Classifies curve shape, symmetry, and concavity in natural Indonesian.
function classifyCurve(walk: Point[], trendText: string, peak?: Point, valley?: Point): { shape: string; symmetry?: string } {
  const parts = trendText.split(" lalu ");
  const first = walk[0]!;
  const last = walk[walk.length - 1]!;
  const spanX = Math.max(1, Math.abs(last.x - first.x));

  if (trendText === "datar") return { shape: "Garis mendatar (konstan)" };

  if (parts.length === 2 && parts[0] === "naik" && parts[1] === "turun" && peak) {
    const leftSpan = Math.max(1, peak.x - first.x);
    const rightSpan = Math.max(1, last.x - peak.x);
    const ratio = leftSpan / rightSpan;
    const symmetry =
      ratio >= 0.78 && ratio <= 1.28
        ? "relatif simetris di sekitar puncak"
        : ratio > 1.28
          ? "condong ke kanan (kenaikan lebih landai daripada penurunan)"
          : "condong ke kiri (kenaikan lebih curam daripada penurunan)";
    return { shape: "Kurva puncak tunggal (parabola)", symmetry };
  }

  if (parts.length === 2 && parts[0] === "turun" && parts[1] === "naik" && valley) {
    const leftSpan = Math.max(1, valley.x - first.x);
    const rightSpan = Math.max(1, last.x - valley.x);
    const ratio = leftSpan / rightSpan;
    const symmetry =
      ratio >= 0.78 && ratio <= 1.28
        ? "relatif simetris di sekitar titik terendah"
        : ratio > 1.28
          ? "condong ke kanan"
          : "condong ke kiri";
    return { shape: "Kurva lembah tunggal (parabola terbuka ke atas)", symmetry };
  }

  if (parts.length >= 3) {
    return { shape: "Kurva bergelombang (beberapa puncak dan lembah)" };
  }

  // Monotonic rising or falling: distinguish linear vs concave up/down.
  const r2 = linearR2(walk);
  const mid = walk[walk.length >> 1]!;
  const chordY = first.y + ((mid.x - first.x) / spanX) * (last.y - first.y);
  // Remember image y grows downward: mid.y < chordY means curve bows UPWARD visually.
  const heightSpan = Math.max(1, Math.abs(last.y - first.y));
  const bow = (chordY - mid.y) / heightSpan;

  if (trendText === "naik") {
    if (r2 >= 0.965) return { shape: "Garis linear naik" };
    if (bow < -0.08) return { shape: "Kurva naik melengkung ke atas (eksponensial)" };
    if (bow > 0.08) return { shape: "Kurva naik melandai (logaritmik)" };
    return { shape: "Kurva monoton naik" };
  }

  if (trendText === "turun") {
    if (r2 >= 0.965) return { shape: "Garis linear turun" };
    if (bow < -0.08) return { shape: "Kurva turun meluruh (eksponensial)" };
    if (bow > 0.08) return { shape: "Kurva turun melengkung ke bawah" };
    return { shape: "Kurva monoton turun" };
  }

  return { shape: `Kurva ${trendText}` };
}

// Where two hand-traced polylines cross, in image pixels. Two strokes that only
// run alongside each other are not an intersection.
function polylineCrossing(a: Point[], b: Point[]): Point | null {
  for (let i = 1; i < a.length; i++) {
    const p = a[i - 1]!;
    const q = a[i]!;
    for (let j = 1; j < b.length; j++) {
      const r = b[j - 1]!;
      const s = b[j]!;
      const den = (q.x - p.x) * (s.y - r.y) - (q.y - p.y) * (s.x - r.x);
      if (Math.abs(den) < 1e-9) continue;
      const t = ((r.x - p.x) * (s.y - r.y) - (r.y - p.y) * (s.x - r.x)) / den;
      const u = ((r.x - p.x) * (q.y - p.y) - (r.y - p.y) * (q.x - p.x)) / den;
      if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) continue;
      return { x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y) };
    }
  }
  return null;
}

// An axis's calibrated scale covers zero, so a crossing of y = 0 (or x = 0) is
// really the axis the student sees on the paper.
function axisCoversZero(axis: BoardCalibration["x"] | BoardCalibration["y"]): boolean {
  if (!axis) return false;
  const ticks = axis.ticks;
  if (!ticks || ticks.length < 2) return true;
  if (ticks.some((t) => Math.abs(t.value) < 1e-6)) return true;
  const values = ticks.map((t) => t.value);
  return Math.min(...values) < 0 && Math.max(...values) > 0;
}

export type PlottedInput = {
  id: string;
  label: string;
  spokenName: string;
  at: Point;
  norm: Point;
  coordText: string;
  isPeak: boolean;
  isValley: boolean;
};

// Determines a point's phase on the primary curve ("puncak kurva", "fase naik", "fase turun", etc.).
export function pointPhase(
  at: Point,
  walk: Point[],
  isPeak: boolean,
  isValley: boolean,
  peak?: Point,
  valley?: Point,
): { role: BoardAnalysisPoint["role"]; roleLabel: string; spokenPhrase: string } {
  if (isPeak) return { role: "peak", roleLabel: "Puncak kurva", spokenPhrase: "puncak kurva" };
  if (isValley) return { role: "valley", roleLabel: "Titik terendah", spokenPhrase: "titik terendah" };
  if (peak && !valley) {
    return at.x <= peak.x
      ? { role: "rising", roleLabel: "Fase naik", spokenPhrase: "pada fase naik" }
      : { role: "falling", roleLabel: "Fase turun", spokenPhrase: "pada fase turun" };
  }
  if (valley && !peak) {
    return at.x <= valley.x
      ? { role: "falling", roleLabel: "Fase turun", spokenPhrase: "pada fase turun" }
      : { role: "rising", roleLabel: "Fase naik", spokenPhrase: "pada fase naik" };
  }
  // Estimate local slope on the curve around the nearest sample.
  if (walk.length >= 3) {
    let bestIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < walk.length; i++) {
      const d = Math.hypot(walk[i]!.x - at.x, walk[i]!.y - at.y);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    const prev = walk[Math.max(0, bestIdx - 2)]!;
    const next = walk[Math.min(walk.length - 1, bestIdx + 2)]!;
    const dy = prev.y - next.y; // positive = rising visually
    const dx = Math.max(1, Math.abs(next.x - prev.x));
    if (dy / dx > 0.12) return { role: "rising", roleLabel: "Fase naik", spokenPhrase: "pada fase naik" };
    if (dy / dx < -0.12) return { role: "falling", roleLabel: "Fase turun", spokenPhrase: "pada fase turun" };
    return { role: "flat", roleLabel: "Bagian datar", spokenPhrase: "pada bagian datar" };
  }
  return { role: "point", roleLabel: "Titik pada kurva", spokenPhrase: "" };
}

export function analyzeGraph(params: {
  curves: { points: Point[]; trendText: string; peak?: Point; valley?: Point }[];
  calibration?: BoardCalibration;
  plottedPoints: PlottedInput[];
  xScaleValues: string[];
  yScaleValues: string[];
  np: (p: Point) => Point;
}): BoardAnalysis | undefined {
  const { curves, calibration, plottedPoints, xScaleValues, yScaleValues, np } = params;
  const primary = curves[0];
  if (!primary || primary.points.length < 2) return undefined;

  const walk = primary.points[0]!.x <= primary.points[primary.points.length - 1]!.x ? primary.points : [...primary.points].reverse();
  const { shape, symmetry } = classifyCurve(walk, primary.trendText, primary.peak, primary.valley);

  const xRange = xScaleValues.length >= 2 ? `${xScaleValues[0]} sampai ${xScaleValues.at(-1)}` : undefined;
  const yRange = yScaleValues.length >= 2 ? `${yScaleValues[0]} sampai ${yScaleValues.at(-1)}` : undefined;

  const startNorm = np(walk[0]!);
  const endNorm = np(walk[walk.length - 1]!);
  const startCoord = formatCoordinate(calibration, startNorm.x, startNorm.y);
  const endCoord = formatCoordinate(calibration, endNorm.x, endNorm.y);

  let peakInfo: { coordText: string; point: Point } | undefined;
  if (primary.peak) {
    const pNorm = np(primary.peak);
    peakInfo = { coordText: formatCoordinate(calibration, pNorm.x, pNorm.y), point: pNorm };
  }

  let valleyInfo: { coordText: string; point: Point } | undefined;
  if (primary.valley) {
    const vNorm = np(primary.valley);
    valleyInfo = { coordText: formatCoordinate(calibration, vNorm.x, vNorm.y), point: vNorm };
  }

  const segments: string[] = [];
  if (peakInfo && peakInfo.coordText && startCoord && endCoord) {
    segments.push(`Naik dari ${startCoord} menuju puncak di sekitar ${peakInfo.coordText}.`);
    segments.push(`Turun dari puncak hingga sekitar ${endCoord}.`);
  } else if (valleyInfo && valleyInfo.coordText && startCoord && endCoord) {
    segments.push(`Turun dari ${startCoord} menuju titik terendah di sekitar ${valleyInfo.coordText}.`);
    segments.push(`Naik kembali hingga sekitar ${endCoord}.`);
  } else if (startCoord && endCoord) {
    segments.push(`Bergerak ${primary.trendText} dari sekitar ${startCoord} hingga ${endCoord}.`);
  }

  // A straight line read against its scales gives the equation a student copies.
  const lineNotes: string[] = [];
  if ((shape === "Garis linear naik" || shape === "Garis linear turun") && calibration?.x && calibration?.y) {
    const c0 = boardCoordinate(calibration, startNorm.x, startNorm.y);
    const c1 = boardCoordinate(calibration, endNorm.x, endNorm.y);
    if (c0?.x !== undefined && c0.y !== undefined && c1?.x !== undefined && c1.y !== undefined) {
      const dx = c1.x - c0.x;
      if (Math.abs(dx) > 1e-9) {
        const slope = (c1.y - c0.y) / dx;
        const axisIntercept = c0.y - slope * c0.x;
        const xLabel = calibration.xName || "x";
        const yLabel = calibration.yName || "y";
        const slopeText = formatNumberId(slope, 2);
        const interceptText = formatNumberId(axisIntercept, 2);
        // "y = x + 1", not "y = 1x + 1": a coefficient of one is not written.
        const coefficient = Math.abs(Math.abs(slope) - 1) < 0.005 ? `${slope < 0 ? "-" : ""}` : slopeText;
        const sign = axisIntercept < 0 ? "-" : "+";
        const constant = formatNumberId(Math.abs(axisIntercept), 2);
        lineNotes.push(`Kemiringan garis (slope) ≈ ${slopeText}, memotong sumbu ${yLabel} di sekitar ${yLabel} = ${interceptText}.`);
        lineNotes.push(`Persamaan garis: ${yLabel} = ${coefficient}${xLabel} ${sign} ${constant} (pendekatan dari skala terbaca).`);
      }
    }
  }

  // Where the drawn line crosses an axis whose calibrated scale includes zero.
  const interceptNotes: string[] = [];
  if (calibration?.x && calibration?.y && axisCoversZero(calibration.x) && axisCoversZero(calibration.y) && walk.length >= 2) {
    const normalized = (p: Point) => {
      const n = np(p);
      return boardCoordinate(calibration, n.x, n.y);
    };
    const steps = Math.max(1, walk.length - 1);
    const stride = 1 / steps;
    let xCross: { point: Point; along: number } | undefined;
    let yCross: { point: Point; along: number } | undefined;
    for (let i = 1; i < walk.length; i++) {
      const a = walk[i - 1]!;
      const b = walk[i]!;
      const ca = normalized(a);
      const cb = normalized(b);
      if (!ca || !cb) continue;
      const along = (i - 1) * stride;
      if (!xCross && ca.y !== undefined && cb.y !== undefined && Math.sign(ca.y) !== Math.sign(cb.y)) {
        const t = ca.y / (ca.y - cb.y);
        if (Number.isFinite(t)) xCross = { point: { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }, along: along + t * stride };
      }
      if (!yCross && ca.x !== undefined && cb.x !== undefined && Math.sign(ca.x) !== Math.sign(cb.x)) {
        const t = ca.x / (ca.x - cb.x);
        if (Number.isFinite(t)) yCross = { point: { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }, along: along + t * stride };
      }
    }
    const xLabel = calibration.xName || "X";
    const yLabel = calibration.yName || "Y";
    const within = (cross?: { along: number }) => !!cross && cross.along > 0.02 && cross.along < 0.98;
    const noteFor = (label: string, axis: "x" | "y", cross?: { point: Point }) => {
      if (!cross) return "";
      const coord = normalized(cross.point);
      const value = axis === "x" ? coord?.x : coord?.y;
      const scale = axis === "x" ? calibration.x : calibration.y;
      if (value === undefined || !scale) return "";
      return `Memotong sumbu ${label} di sekitar ${axis} = ${formatNumberId(value, scale.decimals)}.`;
    };
    const xPoint = within(xCross) ? xCross!.point : undefined;
    const yPoint = within(yCross) ? yCross!.point : undefined;
    const samePoint = xPoint && yPoint && Math.hypot(np(xPoint).x - np(yPoint).x, np(xPoint).y - np(yPoint).y) <= 10;
    if (samePoint) {
      interceptNotes.push("Melewati titik asal (0, 0) pada skala terbaca.");
    } else {
      const xNote = noteFor(xLabel, "x", xPoint ? { point: xPoint } : undefined);
      const yNote = noteFor(yLabel, "y", yPoint ? { point: yPoint } : undefined);
      if (xNote) interceptNotes.push(xNote);
      if (yNote) interceptNotes.push(yNote);
    }
  }

  // A second curve on the same paper: name it, and where the two cross.
  const secondaryNotes: string[] = [];
  const spokenExtras: string[] = [];
  if (curves.length >= 2) {
    const ordered = (curve: (typeof curves)[number]) =>
      curve.points[0]!.x <= curve.points[curve.points.length - 1]!.x ? curve.points : [...curve.points].reverse();
    for (let i = 1; i < curves.length; i++) {
      const pts = ordered(curves[i]!);
      const name = classifyCurve(pts, curves[i]!.trendText, curves[i]!.peak, curves[i]!.valley).shape;
      const from = formatCoordinate(calibration, np(pts[0]!).x, np(pts[0]!).y);
      const to = formatCoordinate(calibration, np(pts[pts.length - 1]!).x, np(pts[pts.length - 1]!).y);
      const prefix = i === 1 ? "Kurva kedua" : `Kurva ${i + 1}`;
      secondaryNotes.push(`${prefix}: ${name.toLowerCase()}${from && to ? `, dari sekitar ${from} hingga ${to}` : ""}.`);
    }
    const crossing = polylineCrossing(curves[0]!.points, curves[1]!.points);
    if (crossing && calibration?.x && calibration?.y) {
      const n = np(crossing);
      const coordText = formatCoordinate(calibration, n.x, n.y);
      if (coordText) {
        const sentence = `Dua kurva berpotongan di sekitar ${coordText}.`;
        secondaryNotes.push(sentence);
        spokenExtras.push(sentence);
      }
    }
  }

  const orderedPoints = [...plottedPoints].sort((a, b) => a.norm.x - b.norm.x);
  const analysisPoints: BoardAnalysisPoint[] = orderedPoints.map((p) => {
    const phase = pointPhase(p.at, walk, p.isPeak, p.isValley, primary.peak, primary.valley);
    const coordinate = boardCoordinate(calibration, p.norm.x, p.norm.y) ?? undefined;
    return {
      id: p.id,
      label: p.label,
      spokenName: p.spokenName,
      ...(coordinate ? { coordinate } : {}),
      coordText: p.coordText,
      role: phase.role,
      roleLabel: phase.roleLabel,
    };
  });

  const insights: string[] = [];
  insights.push(`Bentuk: ${shape}${symmetry ? `, ${symmetry}` : ""}.`);
  if (xRange || yRange) {
    const xLabel = calibration?.xName || "X";
    const yLabel = calibration?.yName || "Y";
    const ranges = [xRange ? `sumbu ${xLabel} (${xRange})` : "", yRange ? `sumbu ${yLabel} (${yRange})` : ""].filter(Boolean);
    insights.push(`Skala terkalibrasi: ${ranges.join(" dan ")}.`);
  }
  for (const seg of segments) insights.push(seg);
  insights.push(...lineNotes, ...interceptNotes, ...secondaryNotes);
  if (analysisPoints.length) {
    const summaryPts = analysisPoints
      .slice(0, 6)
      .map((p) => `${p.label}${p.coordText ? ` (${p.coordText})` : ""}${p.role === "peak" ? " · Puncak" : p.role === "valley" ? " · Lembah" : ` · ${p.roleLabel}`}`);
    insights.push(`Titik penting: ${summaryPts.join("; ")}.`);
  }

  const spokenParts: string[] = [
    `Ini ${shape.toLowerCase()}${symmetry ? `, ${symmetry}` : ""}.`,
    ...segments,
    ...interceptNotes,
    ...spokenExtras,
  ];
  if (analysisPoints.length) {
    const spokenPts = analysisPoints
      .slice(0, 6)
      .map((p) => `${p.spokenName}${p.roleLabel ? ` (${p.roleLabel.toLowerCase()})` : ""}${p.coordText ? ` di ${p.coordText}` : ""}`);
    spokenParts.push(`Terdapat ${analysisPoints.length} titik pada kurva: ${spokenPts.join("; ")}.`);
  }

  return {
    category: "graph",
    shape,
    trend: primary.trendText,
    ...(symmetry ? { symmetry } : {}),
    ...(xRange ? { xRange } : {}),
    ...(yRange ? { yRange } : {}),
    ...(peakInfo ? { peak: peakInfo } : {}),
    ...(valleyInfo ? { valley: valleyInfo } : {}),
    segments,
    points: analysisPoints,
    insights,
    spoken: spokenParts.join(" "),
  };
}

// Matches dimensional / STEM measurement annotations like "6 cm", "r = 5", "t = 12 m", "90°", "x = 3".
const MEASUREMENT_RE = /(?:\b[a-zA-Z]{1,3}\s*=\s*-?\d+(?:[.,]\d+)?(?:\s*(?:cm|mm|m|km|kg|g|s|ms|Hz|N|J|W|V|A|Ω|mol|K|°C|°))?\b|\b\d+(?:[.,]\d+)?\s*(?:cm|mm|m|km|kg|g|s|ms|Hz|N|J|W|V|A|Ω|mol|K|°C|°)\b)/gi;

// Matches mathematical or scientific formulas/equations.
export const FORMULA_RE = /(?:[=≈≠≤≥<>±√∫∑π]|\b(?:sin|cos|tan|log|ln|lim)\b|[a-zA-Z]\s*[+\-*/^²³]\s*[a-zA-Z0-9])/i;

// Names the maths a formula belongs to, from the expression alone.
function formulaSubtype(exprs: string[]): string {
  const joined = exprs.join(" ");
  if (/\b(?:sin|cos|tan|sec|csc|cot|log|ln)\b/i.test(joined)) return "Fungsi trigonometri";
  if (/(?:\^\s*2\b|²)/.test(joined)) return "Persamaan kuadrat";
  const linear =
    /[a-zA-Z]\s*=\s*[-+]?\d+(?:[.,]\d+)?\s*(?:[a-zA-Z]|[+\-*/])/.test(joined) ||
    /\b\d+\s*[a-zA-Z]\s*[+\-]\s*\d+\s*=\s*[-+]?\d+/.test(joined);
  if (linear) return "Persamaan linear";
  return "Rumus / persamaan aljabar";
}

// Spells an expression the way an Indonesian teacher reads it aloud.
function readFormula(expr: string): string {
  return expr
    .replace(/²/g, " kuadrat ")
    .replace(/\^\s*2\b/g, " kuadrat ")
    .replace(/\^\s*3\b/g, " pangkat tiga ")
    .replace(/[×·*]/g, " dikali ")
    .replace(/[÷/]/g, " dibagi ")
    .replace(/\+/g, " ditambah ")
    .replace(/\s+-\s+/g, " dikurangi ")
    .replace(/=/g, " sama dengan ")
    .replace(/≈/g, " kira-kira ")
    .replace(/√/g, " akar ")
    .replace(/π/g, " pi ")
    .replace(/≤/g, " kurang dari atau sama dengan ")
    .replace(/≥/g, " lebih dari atau sama dengan ")
    .replace(/\s+/g, " ")
    .trim();
}

// Electrical readings on a circuit board, grouped the way a lesson names them.
function electricalGroups(text: string): string[] {
  const pattern = /\b(\d+(?:[.,]\d+)?)\s*(kΩ|kohm|Ω|ohm|mA|A|V|volt|ampere)\b/gi;
  const groups: Record<string, string[]> = { Tegangan: [], Hambatan: [], Arus: [] };
  for (const match of text.matchAll(pattern)) {
    const value = match[1]!;
    const unit = match[2]!;
    const bare = unit.toLowerCase();
    const group = bare === "v" || bare === "volt" ? "Tegangan" : bare === "ω" || bare === "ohm" || bare === "kω" || bare === "kohm" ? "Hambatan" : "Arus";
    const reading = `${value} ${unit}`;
    if (!groups[group]!.includes(reading)) groups[group]!.push(reading);
  }
  return Object.entries(groups)
    .filter(([, values]) => values.length)
    .map(([label, values]) => `${label}: ${values.join(", ")}`);
}

// Properties a student should hear about the shapes on the paper.
function shapePropertyNotes(marks: BoardMark[]): string[] {
  const notes: string[] = [];
  const seen = new Set<string>();
  for (const mark of marks) {
    const name = mark.shape?.name;
    if (!name || seen.has(name)) continue;
    seen.add(name);
    if (name.startsWith("segitiga")) {
      if (name.includes("siku-siku")) notes.push("Memiliki satu sudut siku-siku (90°).");
      else if (name.includes("sama sisi")) notes.push("Ketiga sisinya sama panjang dan setiap sudutnya 60°.");
      else if (name.includes("sama kaki")) notes.push("Dua sisinya sama panjang, dengan dua sudut alas yang sama besar.");
      else notes.push("Jumlah sudut dalam segitiga ialah 180°.");
      continue;
    }
    if (name === "persegi") {
      notes.push("Keempat sisinya sama panjang dan setiap sudutnya 90°.");
    } else if (name === "persegi panjang") {
      const ratio = mark.h > 0 ? mark.w / mark.h : 1;
      const orientation = ratio >= 1.25 ? "mendatar, lebarnya lebih besar daripada tingginya" : ratio <= 0.8 ? "tegak, tingginya lebih besar daripada lebarnya" : "hampir persegi";
      notes.push(`Bentuk ${orientation} (perbandingan panjang : lebar ≈ ${formatNumberId(ratio, 1)} : 1).`);
    } else if (name === "jajar genjang") {
      notes.push("Sisi-sisi yang berhadapan sejajar dan sama panjang.");
    } else if (name === "belah ketupat") {
      notes.push("Keempat sisinya sama panjang dan diagonalnya saling tegak lurus.");
    } else if (name === "trapesium") {
      notes.push("Memiliki tepat sepasang sisi yang sejajar.");
    } else if (name === "layang-layang") {
      notes.push("Dua pasang sisi yang berdekatan sama panjang.");
    } else if (name === "lingkaran") {
      notes.push("Semua titik pada lingkaran berjarak sama dari pusatnya.");
    } else if (name === "elips") {
      notes.push("Elips memiliki dua sumbu simetri.");
    } else if (name === "segi lima") {
      notes.push("Segi lima memiliki lima sisi dan jumlah sudut dalam 540°.");
    } else if (name === "segi enam") {
      notes.push("Segi enam memiliki enam sisi dan jumlah sudut dalam 720°.");
    }
  }
  return notes;
}

// The named solid, or the projection the ink suggests, in Indonesian.
function solidName(text: string, fallback: string): string {
  const words: [RegExp, string][] = [
    [/\bkubus\b/i, "kubus"],
    [/\bbalok\b/i, "balok"],
    [/\bprisma\b/i, "prisma"],
    [/\blimas\b/i, "limas"],
    [/\btabung\b/i, "tabung"],
    [/\bkerucut\b/i, "kerucut"],
    [/\bbola\b/i, "bola"],
  ];
  for (const [pattern, name] of words) if (pattern.test(text)) return name;
  return fallback;
}

// Deterministic general-STEM interpreter for non-graph boards:
// - 3D solid projection cues (cube/cuboid/prism, pyramid, cylinder/cone, sphere)
// - 2D geometry shapes with extracted dimensions & labels
// - Flowcharts with ordered step sequence
// - Formulas & equations
export function analyzeGeneralBoard(params: {
  kind: BoardKind;
  lines: BoardLine[];
  marks: BoardMark[];
  readableTexts: string[];
}): BoardAnalysis | undefined {
  const { kind, lines, marks, readableTexts } = params;
  const shapes = marks.filter((m) => m.kind === "shape" && m.shape);
  const textMarks = marks.filter((m) => m.kind === "text" && !m.uncertain);
  const allText = [...shapes.map((s) => s.label), ...textMarks.map((t) => t.label), ...readableTexts].join(" ");
  const measurements = [...new Set((allText.match(MEASUREMENT_RE) ?? []).map((m) => m.trim()))].slice(0, 6);

  // 1. Formula / Equation board
  if (kind === "formula" || (!shapes.length && !lines.length && readableTexts.some((t) => FORMULA_RE.test(t)))) {
    const exprs = readableTexts.filter((t) => t.trim().length > 0).slice(0, 6);
    if (!exprs.length) return undefined;
    const subtype = formulaSubtype(exprs);
    const raw = exprs.join(", ");
    const read = readFormula(raw);
    const insights = [
      `Terdeteksi ekspresi atau rumus STEM: ${exprs.join("; ")}.`,
      `Kategori rumus: ${subtype}.`,
      ...(measurements.length ? [`Besaran / nilai tercatat: ${measurements.join(", ")}.`] : []),
    ];
    return {
      category: "formula",
      shape: subtype,
      trend: "rumus",
      segments: [],
      points: [],
      insights,
      spoken: `Terdeteksi rumus atau persamaan: ${raw}. Kategori: ${subtype}. Dibaca: ${read}${/[.!?]$/.test(read) ? "" : "."}`,
    };
  }

  // 2. Circuit / electrical diagram: the model named it, so its boxes and lines
  // read as components and wires, never as flowchart steps.
  if (kind === "circuit") {
    const names = [...new Set(shapes.map((s) => s.shape!.name))];
    const links = lines.filter((l) => l.role === "link").length;
    // A circuit the reader saw as wires has no boxed components. Counting them
    // as "0 komponen" reads like a failure; describe the elements it does have.
    const count = shapes.length
      ? `${shapes.length} komponen`
      : lines.length
        ? `${lines.length} elemen rangkaian`
        : null;
    const lead = count ? `Rangkaian listrik dengan ${count}` : "Rangkaian listrik yang komponennya belum terbaca";
    const wires = links
      ? shapes.length
        ? ` dan ${links} kabel/penghubung`
        : `, termasuk ${links} penghubung`
      : "";
    const electrical = electricalGroups(allText);
    const topology = links >= 3 || shapes.length >= 3 ? "paralel / bercabang" : links || shapes.length ? "seri" : "";
    const insights = [
      `${lead}${wires}.`,
      ...(names.length ? [`Komponen terbaca: ${names.join(", ")}.`] : []),
      ...(electrical.length
        ? [`Besaran listrik — ${electrical.join("; ")}.`]
        : measurements.length
          ? [`Nilai terbaca: ${measurements.join(", ")}.`]
          : []),
      ...(topology ? [`Topologi rangkaian: ${topology}.`] : []),
    ];
    return {
      category: "diagram",
      shape: "Rangkaian listrik",
      trend: "rangkaian",
      segments: [
        shapes.length
          ? `${shapes.length} komponen${links ? `, ${links} penghubung` : ""}${names.length ? `: ${names.join(", ")}` : ""}.`
          : lines.length
            ? `${lines.length} elemen rangkaian${links ? `, ${links} penghubung` : ""}.`
            : "Belum ada komponen atau penghubung yang terbaca.",
      ],
      points: shapes.slice(0, 6).map((s, idx) => ({
        id: s.id,
        label: s.label.length > 14 ? `${s.label.slice(0, 13)}…` : s.label,
        spokenName: s.spoken,
        coordText: s.shape!.name,
        role: "point",
        roleLabel: `Komponen ${idx + 1}`,
      })),
      insights,
      spoken: `${lead}${wires}${names.length ? `, yaitu ${names.join(", ")}` : ""}.${electrical.length ? ` Besaran listrik — ${electrical.join("; ")}.` : ""}${topology ? ` Topologi: ${topology}.` : ""}`,
    };
  }

  // 3. Flowchart / Process Diagram
  if (kind === "flowchart" && shapes.length >= 2) {
    // Order steps primarily top-to-bottom, then left-to-right.
    const spanY = Math.max(...shapes.map((s) => s.y)) - Math.min(...shapes.map((s) => s.y));
    const spanX = Math.max(...shapes.map((s) => s.x)) - Math.min(...shapes.map((s) => s.x));
    const verticalFlow = spanY >= spanX * 0.7;
    const ordered = [...shapes].sort((a, b) => (verticalFlow ? a.y - b.y || a.x - b.x : a.x - b.x || a.y - b.y));
    const stepLabels = ordered.map((s, idx) => (s.label && s.label !== s.shape?.name ? s.label : `Langkah ${idx + 1}`));
    const links = lines.filter((l) => l.role === "link").length;
    // A diamond is a decision, a rounded node starts or ends the flow, and a
    // rectangle is a plain step: the three shapes a flowchart lesson teaches.
    const stepKind = (s: (typeof ordered)[number]) => {
      const name = s.shape!.name;
      if (name === "belah ketupat") return "keputusan";
      if (name === "elips" || name === "lingkaran") return "awal/akhir";
      if (name.startsWith("persegi")) return "proses";
      return "langkah";
    };
    const labelled = ordered.map((s, idx) => ({ mark: s, label: stepLabels[idx]!, kind: stepKind(s) }));
    const decisions = labelled.filter((step) => step.kind === "keputusan");
    const rounded = labelled.filter((step) => step.kind === "awal/akhir");
    const insights = [
      `Alur ${verticalFlow ? "atas ke bawah" : "kiri ke kanan"} terdiri dari ${ordered.length} blok${links ? ` dengan ${links} garis penghubung` : ""}.`,
      `Urutan blok: ${stepLabels.join(" → ")}.`,
      ...(decisions.length ? [`Langkah keputusan/percabangan: ${decisions.map((step) => step.label).join(", ")}.`] : []),
      ...(rounded.length ? [`Simpul awal/akhir berbentuk ${rounded[0]!.mark.shape!.name}: ${rounded.map((step) => step.label).join(", ")}.`] : []),
      ...(labelled.some((step) => step.kind === "proses")
        ? [`Langkah proses berbentuk kotak: ${labelled.filter((step) => step.kind === "proses").map((step) => step.label).join(", ")}.`]
        : []),
      ...(measurements.length ? [`Nilai tercatat: ${measurements.join(", ")}.`] : []),
    ];
    return {
      category: "flowchart",
      shape: `Diagram alir (${ordered.length} langkah)`,
      trend: verticalFlow ? "atas ke bawah" : "kiri ke kanan",
      segments: [`Urutan: ${stepLabels.join(" → ")}.`, ...(decisions.length ? [`Percabangan keputusan: ${decisions.map((step) => step.label).join(", ")}.`] : [])],
      points: ordered.map((s, idx) => ({
        id: s.id,
        label: stepLabels[idx]!.length > 14 ? `${stepLabels[idx]!.slice(0, 13)}…` : stepLabels[idx]!,
        spokenName: s.spoken,
        coordText: `Langkah ${idx + 1}`,
        role: "point",
        roleLabel: stepKind(s) === "keputusan" ? "Keputusan" : stepKind(s) === "awal/akhir" ? "Awal/akhir" : `Langkah ${idx + 1}`,
      })),
      insights,
      spoken: `Diagram alir ${verticalFlow ? "dari atas ke bawah" : "dari kiri ke kanan"} dengan ${ordered.length} langkah: ${stepLabels.join(", lalu ")}.${decisions.length ? ` Ada ${decisions.length} titik keputusan/percabangan.` : ""}`,
    };
  }

  // 4. 2D Geometry & 3D Solid Projection cues
  if (shapes.length >= 1) {
    const names = shapes.map((s) => s.shape!.name);
    const hasRect = names.some((n) => n === "persegi" || n === "persegi panjang");
    const hasPara = names.some((n) => n === "jajar genjang");
    const hasTri = names.some((n) => n.startsWith("segitiga"));
    const hasEllipse = names.some((n) => n === "elips");
    const hasCircle = names.some((n) => n === "lingkaran");
    const linkCount = lines.filter((l) => l.role === "link").length;

    let solidHint = "";
    if ((hasRect && hasPara) || (shapes.filter((s) => s.shape!.name.startsWith("persegi")).length >= 2 && linkCount >= 2)) {
      solidHint = "Proyeksi bangun ruang (kubus / balok / prisma)";
    } else if (hasEllipse && linkCount >= 2) {
      solidHint = "Proyeksi bangun ruang (tabung / kerucut)";
    } else if (hasCircle && hasEllipse) {
      solidHint = "Proyeksi bangun ruang (bola)";
    } else if (hasTri && linkCount >= 2) {
      solidHint = "Proyeksi bangun ruang (limas / prisma segitiga)";
    }

    const uniqueNames = [...new Set(names)];
    // A kind the model named beats the ink's own cues: a solid is never called
    // flat, and a flat drawing under a 2D hint is not called a solid.
    const flat = kind === "2d_geometry";
    const solid = kind === "3d_solid" || (!flat && Boolean(solidHint));
    const head = (label: string) => `${label} (${uniqueNames.join(", ")})`;
    const shapeHeadline =
      kind === "3d_solid" ? head("Bangun ruang") : flat ? head("Bangun datar") : solidHint || head("Bangun geometri");
    // Shape properties a student would be asked about: right angles, equal
    // sides, proportions, and the solid's own name when it is written.
    const properties = shapePropertyNotes(shapes);
    if (solid) {
      const fallback = solidHint.replace(/^Proyeksi bangun ruang \((.+)\)$/, "$1");
      const named = solidName(allText, fallback);
      if (named) properties.unshift(`Jenis bangun ruang: ${named.charAt(0).toUpperCase()}${named.slice(1)}.`);
    }
    const insights = [
      `Terdeteksi ${shapes.length} bidang: ${uniqueNames.join(", ")}${linkCount ? `, dengan ${linkCount} garis/rusuk tambahan` : ""}.`,
      ...(solidHint ? [`Pola garis dan bidang menunjukkan ${solidHint.toLowerCase()}.`] : []),
      ...properties,
      ...(measurements.length ? [`Ukuran / anotasi terbaca: ${measurements.join(", ")}.`] : []),
    ];

    return {
      category: "geometry",
      shape: shapeHeadline,
      trend: solid ? "bangun ruang" : "bangun datar",
      segments: [],
      points: shapes.slice(0, 6).map((s, idx) => ({
        id: s.id,
        label: s.label.length > 14 ? `${s.label.slice(0, 13)}…` : s.label,
        spokenName: s.spoken,
        coordText: s.shape!.name,
        role: "point",
        roleLabel: `Bidang ${idx + 1}`,
      })),
      insights,
      spoken: `${shapeHeadline}. ${insights[0]}${measurements.length ? ` Ukuran terbaca: ${measurements.join(", ")}.` : ""}`,
    };
  }

  // 5. General STEM diagram (lines/strokes/labels without axes or closed shapes)
  if (lines.length || textMarks.length) {
    const insights = [
      `Sketsa umum dengan ${lines.length} garis/kurva dan ${textMarks.length} label terbaca.`,
      ...(measurements.length ? [`Ukuran / nilai terbaca: ${measurements.join(", ")}.`] : []),
    ];
    return {
      category: "diagram",
      shape: "Diagram / Sketsa STEM",
      trend: "sketsa",
      segments: [],
      points: [],
      insights,
      spoken: `Sketsa STEM dengan ${lines.length} garis dan ${textMarks.length} label.`,
    };
  }

  return undefined;
}
