// Stage 4 benchmark. These tests lock the current pipeline's known failures as
// baselines: the numbers below are exactly what Steps 2-5 must improve.
// The pipeline mirrors readPhoto's pure core (OCR side 800 here, not 1280) and
// excludes the native re-OCR / closer-look stage; see fixtures/scene.ts.

import { describe, expect, test } from "bun:test";
import type { AxisScale, Board, BoardCalibration } from "../../board";
import type { Ink } from "../ink";
import { findInk, toColor, toGray } from "../ink";
import { buildBoard, looksLikeText, splitNumbers, type Text } from "../scene";
import {
  CLIPPED_RIGHT,
  DARK_SCREEN,
  FIXTURES,
  FORMULA_NOTES,
  LAPTOP_LINE_CHART,
  PAPER_PARABOLA,
  WHITEBOARD_3D,
  BAR_CHART,
  detectionsToBoxes,
  ocrFromScene,
  renderScene,
  textBox,
  type FixtureTruth,
  type Rect,
  type SceneFixture,
} from "./scene";
import {
  chromeLeakCount,
  chromeLeakTexts,
  curveLines,
  fabricatedTickValues,
  iou,
  legKindAccuracy,
  measure,
  parabolaClaimed,
  predictedAxisTicks,
  predictedYTicks,
  seriesAccuracy,
  surfaceIoU,
  tickPrecisionRecall,
  vertexF1,
  xSlotAccuracy,
} from "./metrics";

type PipelineRun = {
  fixture: SceneFixture;
  rgba: ReturnType<typeof renderScene>;
  gray: ReturnType<typeof toGray>;
  color: ReturnType<typeof toColor>;
  detections: ReturnType<typeof ocrFromScene>;
  texts: Text[];
  ink: Ink;
  board: Board;
};

const cache = new Map<string, PipelineRun>();

function run(fixture: SceneFixture): PipelineRun {
  const cached = cache.get(fixture.id);
  if (cached) return cached;
  const rgba = renderScene(fixture.scene);
  const gray = toGray(rgba.data, rgba.width, rgba.height, 800);
  const color = toColor(rgba.data, rgba.width, rgba.height, 800);
  const scale = gray.width / fixture.scene.width;
  const detections = ocrFromScene(fixture.scene, fixture.seed);
  const texts: Text[] = detectionsToBoxes(detections, scale)
    .filter((text) => looksLikeText(text, gray.width, gray.height))
    .flatMap((text) => splitNumbers(text, gray));
  const ink = findInk(gray, texts.map((text) => text.rect));
  const board = buildBoard(ink, texts, undefined, { color });
  const result: PipelineRun = { fixture, rgba, gray, color, detections, texts, ink, board };
  cache.set(fixture.id, result);
  return result;
}

// Surface truth is in scene pixels; the ink pass works on the smaller gray
// copy, so map its rectangle back to the scene before scoring.
function surfaceOf(runResult: PipelineRun) {
  const surface = runResult.ink.surface;
  if (!surface) return undefined;
  const sx = runResult.fixture.scene.width / runResult.gray.width;
  const sy = runResult.fixture.scene.height / runResult.gray.height;
  return { x: surface.rect.x * sx, y: surface.rect.y * sy, w: surface.rect.w * sx, h: surface.rect.h * sy };
}

function truth(overrides: Partial<FixtureTruth> = {}): FixtureTruth {
  return { id: "metric", mode: "chart", chromeTokens: [], ...overrides };
}

function yScale(ticks: { pos: number; value: number }[]): AxisScale {
  return {
    ax: 0,
    ay: 0,
    ux: 0,
    uy: 1,
    slope: -0.1,
    intercept: 70,
    decimals: 0,
    ticks: ticks.map((tick) => ({ ...tick, label: String(tick.value), point: { x: 0, y: tick.pos } })),
  };
}

function emptyBoard(overrides: Partial<Board> = {}): Board {
  return { found: true, hint: "", kind: "graph", title: "", summary: "", uncertain: "", lines: [], marks: [], labels: [], ...overrides };
}

describe("scene renderer", () => {
  test("renders a crisp 5x7 glyph and reports its box", () => {
    const scene = {
      width: 40,
      height: 20,
      background: [255, 255, 255] as [number, number, number],
      layers: [{ kind: "text" as const, text: "A", at: { x: 2, y: 2 }, size: 7, color: [0, 0, 0] as [number, number, number] }],
    };
    const image = renderScene(scene);
    expect(image.width).toBe(40);
    expect(image.height).toBe(20);
    const at = (x: number, y: number) => image.data[(y * image.width + x) * 4]!;
    expect(at(3, 2)).toBe(0);
    expect(at(2, 2)).toBe(255);
    expect(image.data[3]).toBe(255);
  });

  test("scales text boxes with the embedded font", () => {
    const small = textBox("A", { x: 0, y: 0 }, 7);
    expect(small.w).toBe(5);
    expect(small.h).toBe(7);
    const large = textBox("AB", { x: 0, y: 0 }, 14);
    expect(large.scale).toBe(2);
    expect(large.w).toBe(22);
    expect(large.h).toBe(14);
  });

  test("renders the same scene byte-for-byte", () => {
    const first = renderScene(LAPTOP_LINE_CHART.scene);
    const second = renderScene(LAPTOP_LINE_CHART.scene);
    expect(first.width).toBe(960);
    expect(first.height).toBe(540);
    expect(first.data).toEqual(second.data);
  });

  test("moire is applied only when requested", () => {
    const clean = renderScene({ width: 30, height: 30, background: [200, 200, 200], layers: [] });
    const moire = renderScene({ width: 30, height: 30, background: [200, 200, 200], layers: [{ kind: "moire", amp: 4, period: 9 }] });
    expect(clean.data).not.toEqual(moire.data);
  });
});

describe("OCR simulator", () => {
  test("is deterministic and seed-sensitive", () => {
    const a = ocrFromScene(LAPTOP_LINE_CHART.scene, LAPTOP_LINE_CHART.seed);
    const b = ocrFromScene(LAPTOP_LINE_CHART.scene, LAPTOP_LINE_CHART.seed);
    const c = ocrFromScene(LAPTOP_LINE_CHART.scene, LAPTOP_LINE_CHART.seed + 1);
    expect(a).toEqual(b);
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(c));
  });

  test("reproduces the real URL corruption and chrome fragments", () => {
    const texts = ocrFromScene(LAPTOP_LINE_CHART.scene, LAPTOP_LINE_CHART.seed).map((detection) => detection.text);
    expect(texts.some((text) => text.includes("comy") && text.includes("hackathon = 9,1"))).toBe(true);
    expect(texts).toContain("CO");
    expect(texts).toContain("GD");
    expect(texts).toContain("9,1");
  });

  test("drops or misreads some keyboard tokens", () => {
    const keys = ["Esc", "@", "#", "$", "%", "6", "7", "8", "Prt Sc", "Backspace", "Insert"];
    const texts = ocrFromScene(LAPTOP_LINE_CHART.scene, LAPTOP_LINE_CHART.seed).map((detection) => detection.text);
    expect(texts.filter((text) => keys.includes(text)).length).toBeLessThan(keys.length);
  });

  test("confuses a digit in the dark-screen ticks", () => {
    const texts = ocrFromScene(DARK_SCREEN.scene, DARK_SCREEN.seed).map((detection) => detection.text);
    expect(texts).toContain("9");
    expect(texts).not.toContain("15");
  });
});

describe("fixture ground truth", () => {
  test("contains every required fixture exactly once", () => {
    const ids = FIXTURES.map((fixture) => fixture.id);
    expect(ids).toEqual([
      "laptop-line-chart",
      "paper-parabola",
      "whiteboard-3d",
      "formula-notes",
      "bar-chart",
      "clipped-right",
      "dark-screen",
    ]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("laptop truth is the seven-point piecewise series", () => {
    expect(LAPTOP_LINE_CHART.truth.series?.map((point) => point.value)).toEqual([10, 20, 15, 25, 50, 50, 30]);
    expect(LAPTOP_LINE_CHART.truth.series?.map((point) => point.label)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(LAPTOP_LINE_CHART.truth.legs).toEqual(["naik", "turun", "naik", "naik", "datar", "turun"]);
    expect(LAPTOP_LINE_CHART.truth.yTicks).toEqual([10, 20, 30, 40, 50]);
    expect(LAPTOP_LINE_CHART.truth.chromeTokens).toContain("ADVAN");
  });

  test("clipped truth has six slots and an uncertainty flag", () => {
    expect(CLIPPED_RIGHT.truth.xLabels).toHaveLength(6);
    expect(CLIPPED_RIGHT.truth.uncertain).toBe(true);
  });
});

// Definition of Done for Stages 1-3. These are the contract, not a baseline:
// every fixture must clear every bar, and the old numbers stay in git history.
describe("definition of done", () => {
  for (const fixture of FIXTURES) {
    test(`${fixture.id} meets every metric`, () => {
      const result = run(fixture);
      const { board } = result;
      const metrics = measure(board, fixture.truth);
      expect(board.found).toBe(true);
      expect(metrics.chromeLeak).toBe(0);
      expect(fabricatedTickValues(board, fixture.truth)).toEqual([]);
      expect(metrics.tickRecall).toBeGreaterThanOrEqual(0.9);
      expect(metrics.vertexF1).toBeGreaterThanOrEqual(0.95);
      expect(metrics.seriesAccuracy).toBeGreaterThanOrEqual(0.95);
      expect(metrics.legKindAccuracy).toBeGreaterThanOrEqual(0.95);
      expect(metrics.tableExact).toBe(true);
      expect(metrics.parabolaClaimed).toBe(fixture.truth.expectParabola ?? false);
      expect(surfaceIoU(surfaceOf(result), fixture.truth.surface)).toBeGreaterThanOrEqual(0.9);
      if ((fixture.truth.series ?? []).length) expect(metrics.predictedVertices).toBe(fixture.truth.series!.length);
    }, 20_000);
  }
});

describe("chart narration", () => {
  test("laptop line chart reads the piecewise table, never a parabola", () => {
    const { board } = run(LAPTOP_LINE_CHART);
    const metrics = measure(board, LAPTOP_LINE_CHART.truth);
    expect(board.kind).toBe("graph");
    expect(board.analysis?.category).toBe("graph");
    expect(board.analysis?.shape).toContain("Grafik garis");
    expect(board.summary).toContain("Mon 10");
    expect(board.summary).toContain("Thu 25");
    expect(board.summary).toContain("datar di 50");
    expect(board.summary).not.toContain("parabola");
    expect(metrics.seriesAccuracy).toBe(1);
    expect(metrics.vertexF1).toBe(1);
    expect(metrics.legKindAccuracy).toBe(1);
    expect(board.calibration?.x).toBeUndefined();
  }, 20_000);

  test("dark screen keeps polarity and reads the bright series", () => {
    const { board } = run(DARK_SCREEN);
    const metrics = measure(board, DARK_SCREEN.truth);
    expect(curveLines(board)).toHaveLength(1);
    expect(board.calibration?.y).toBeDefined();
    expect(predictedYTicks(board).sort((a, b) => a - b)).toEqual([0, 5, 10, 15, 20]);
    expect(board.summary).toContain("Mon 4");
    expect(board.summary).toContain("Thu 20");
    expect(metrics.parabolaClaimed).toBe(false);
    expect(metrics.seriesAccuracy).toBe(1);
  }, 20_000);

  test("bar chart keeps its five bar tops and six ticks", () => {
    const { board } = run(BAR_CHART);
    const metrics = measure(board, BAR_CHART.truth);
    expect(board.kind).toBe("graph");
    expect(board.analysis?.shape).toContain("Grafik batang");
    expect(predictedYTicks(board).sort((a, b) => a - b)).toEqual([0, 5, 10, 15, 20, 25]);
    expect(metrics.seriesAccuracy).toBe(1);
    expect(metrics.predictedVertices).toBe(5);
  }, 20_000);

  test("clipped-right infers the missing first slot and says it is unsure", () => {
    const { board } = run(CLIPPED_RIGHT);
    const metrics = measure(board, CLIPPED_RIGHT.truth);
    expect(metrics.xSlotAccuracy).toBe(1);
    expect(board.uncertain.length).toBeGreaterThan(0);
    expect(board.summary).toContain("Mon 10");
    expect(metrics.predictedVertices).toBe(6);
  }, 20_000);
});

describe("non-chart fixtures", () => {
  test("paper parabola stays a two-axis, one-curve parabola", () => {
    const { board } = run(PAPER_PARABOLA);
    expect(board.kind).toBe("graph");
    expect(curveLines(board)).toHaveLength(1);
    expect(parabolaClaimed(board)).toBe(true);
    expect(board.analysis?.shape).toContain("parabola");
    expect(board.calibration).toBeUndefined();
    expect(chromeLeakCount(board, PAPER_PARABOLA.truth)).toBe(0);
  }, 20_000);

  test("whiteboard geometry is a diagram with no calibration", () => {
    const { board } = run(WHITEBOARD_3D);
    expect(board.kind).toBe("diagram");
    expect(board.analysis?.category).toBe("geometry");
    expect(board.calibration).toBeUndefined();
    expect(fabricatedTickValues(board, WHITEBOARD_3D.truth)).toEqual([]);
    expect(curveLines(board)).toHaveLength(0);
    expect(board.summary).toContain("6 cm");
  }, 20_000);

  test("formula notes stay a formula with no scale", () => {
    const { board } = run(FORMULA_NOTES);
    expect(board.kind).toBe("formula");
    expect(board.analysis?.category).toBe("formula");
    expect(board.calibration).toBeUndefined();
    expect(board.summary).toContain("y = 2x + 3");
    expect(chromeLeakCount(board, FORMULA_NOTES.truth)).toBe(0);
  }, 20_000);
});

describe("metric helpers", () => {
  test("IoU is symmetric and bounded", () => {
    const a: Rect = { x: 0, y: 0, w: 10, h: 10 };
    const b: Rect = { x: 5, y: 0, w: 10, h: 10 };
    expect(iou(a, b)).toBeCloseTo(1 / 3, 10);
    expect(iou(b, a)).toBeCloseTo(1 / 3, 10);
  });

  test("chromeLeak counts word tokens but ignores bare digits", () => {
    const board = emptyBoard({ summary: "ADVAN CO dan hackathon.com" });
    const t = truth({ chromeTokens: ["ADVAN", "CO", "9,1", "6"] });
    expect(chromeLeakTexts(board, t)).toEqual(["ADVAN", "CO", "url-like"]);
    expect(chromeLeakCount(emptyBoard({ summary: "grafik naik" }), t)).toBe(0);
    const numeric = truth({ chromeTokens: ["9,1", "6"] });
    expect(chromeLeakCount(emptyBoard({ summary: "tick 9,1 dan 6" }), numeric)).toBe(0);
  });

  test("tick precision and recall list false positives", () => {
    const board = emptyBoard({ calibration: { y: yScale([{ pos: 100, value: 10 }, { pos: 200, value: 20 }, { pos: 300, value: 40 }]) } });
    const t = truth({ yTicks: [10, 20, 30] });
    const score = tickPrecisionRecall(board, t);
    expect(score.matched).toBe(2);
    expect(score.precision).toBeCloseTo(2 / 3, 10);
    expect(score.recall).toBeCloseTo(2 / 3, 10);
    expect(score.falsePositives).toEqual([40]);
    expect(score.missed).toEqual([30]);
    const withX = emptyBoard({ calibration: { y: yScale([{ pos: 100, value: 10 }, { pos: 200, value: 20 }, { pos: 300, value: 40 }]), x: yScale([{ pos: 50, value: 0 }]) } });
    expect(predictedAxisTicks(withX)).toEqual([{ axis: "y", value: 10 }, { axis: "y", value: 20 }, { axis: "y", value: 40 }, { axis: "x", value: 0 }]);
    expect(fabricatedTickValues(withX, t)).toEqual([40, 0]);
  });

  test("vertex F1 requires both position and calibrated value", () => {
    const calibration: BoardCalibration = { y: { ax: 0, ay: 0, ux: 0, uy: 1, slope: -0.1, intercept: 70, decimals: 0 } };
    const t = truth({ series: [{ label: "A", value: 20, x: 500, y: 500 }, { label: "B", value: 30, x: 600, y: 400 }], yTicks: [20, 30] });
    const board = emptyBoard({ calibration, lines: [{ id: "c", label: "", role: "curve", points: [{ x: 500, y: 500 }, { x: 600, y: 400 }], keywords: [] }] });
    expect(vertexF1(board, t)).toBe(1);
    expect(seriesAccuracy(board, t)).toBe(1);
    expect(legKindAccuracy(board, t)).toBe(1);
    const extra = emptyBoard({ calibration, lines: [{ ...board.lines[0]!, points: [{ x: 500, y: 500 }, { x: 550, y: 550 }, { x: 600, y: 400 }] }] });
    expect(vertexF1(extra, t)).toBeCloseTo(0.8, 10);
  });

  test("xSlotAccuracy and parabolaClaimed read the spoken board", () => {
    const board = emptyBoard({
      summary: "Kurva parabola",
      labels: [{ text: "Mon", x: 0, y: 0, w: 10, h: 10 }],
      marks: [{ id: "tue", label: "Tue", spoken: "Titik Tue", kind: "point", x: 0, y: 0, w: 10, h: 10, keywords: [] }],
    });
    expect(xSlotAccuracy(board, truth({ xLabels: ["Mon", "Tue", "Wed"] }))).toBeCloseTo(2 / 3, 10);
    expect(parabolaClaimed(board)).toBe(true);
  });
});