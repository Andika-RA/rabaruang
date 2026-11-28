// Deterministic mathematical & semantic graph interpretation engine.
// Smooths hand-drawn curve polylines and produces Vision-Model-grade Indonesian
// explanations (curve family, symmetry, calibrated intervals, extrema, and
// plotted point roles) with zero hallucination and 100% offline execution.

import { boardCoordinate, formatCoordinate, type BoardAnalysis, type BoardAnalysisPoint, type BoardCalibration, type Point } from "../board";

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
  if (analysisPoints.length) {
    const summaryPts = analysisPoints
      .slice(0, 6)
      .map((p) => `${p.label}${p.coordText ? ` (${p.coordText})` : ""}${p.role === "peak" ? " · Puncak" : p.role === "valley" ? " · Lembah" : ` · ${p.roleLabel}`}`);
    insights.push(`Titik penting: ${summaryPts.join("; ")}.`);
  }

  const spokenParts: string[] = [
    `Ini ${shape.toLowerCase()}${symmetry ? `, ${symmetry}` : ""}.`,
    ...segments,
  ];
  if (analysisPoints.length) {
    const spokenPts = analysisPoints
      .slice(0, 6)
      .map((p) => `${p.spokenName}${p.roleLabel ? ` (${p.roleLabel.toLowerCase()})` : ""}${p.coordText ? ` di ${p.coordText}` : ""}`);
    spokenParts.push(`Terdapat ${analysisPoints.length} titik pada kurva: ${spokenPts.join("; ")}.`);
  }

  return {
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
