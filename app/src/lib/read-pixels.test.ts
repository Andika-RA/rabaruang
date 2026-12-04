/// <reference types="bun" />
// Integration tests for the native-free core readPhoto uses: real pixels in,
// a Board out, with the ink/colour copies aligned and the surface carried
// through both passes. The native re-OCR pass is covered by readPhoto itself.

import { describe, expect, test } from "bun:test";
import { analyzePixels, INK_SIDE } from "./read-pixels";
import { LAPTOP_LINE_CHART, ocrFromScene, renderScene } from "./vision/fixtures/scene";
import { chromeLeakCount, fabricatedTickValues, predictedYTicks, seriesAccuracy, surfaceIoU } from "./vision/fixtures/metrics";

const PHOTO_W = 1599;
const PHOTO_H = 899;

// Bilinear resample, so a 960x540 fixture can stand in for the 1599x899
// phone photo without changing its geometry or the OCR boxes mapped onto it.
function resize(src: Uint8Array, sw: number, sh: number, dw: number, dh: number) {
  const out = new Uint8Array(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const fy = Math.min(sh - 1, Math.max(0, ((y + 0.5) * sh) / dh - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(sh - 1, y0 + 1);
    const wy = fy - y0;
    for (let x = 0; x < dw; x++) {
      const fx = Math.min(sw - 1, Math.max(0, ((x + 0.5) * sw) / dw - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(sw - 1, x0 + 1);
      const wx = fx - x0;
      for (let c = 0; c < 4; c++) {
        const a = src[(y0 * sw + x0) * 4 + c]!;
        const b = src[(y0 * sw + x1) * 4 + c]!;
        const d = src[(y1 * sw + x0) * 4 + c]!;
        const e = src[(y1 * sw + x1) * 4 + c]!;
        out[(y * dw + x) * 4 + c] = Math.round((a * (1 - wx) + b * wx) * (1 - wy) + (d * (1 - wx) + e * wx) * wy);
      }
    }
  }
  return out;
}

const scene = LAPTOP_LINE_CHART.scene;
const rendered = renderScene(scene);
const detections = ocrFromScene(scene, LAPTOP_LINE_CHART.seed);

describe("analyzePixels (read-board core)", () => {
  const analysis = analyzePixels(rendered.data, rendered.width, rendered.height, detections, INK_SIDE);

  test("keeps the ink and colour copies pixel-aligned", () => {
    expect(analysis.gray.width).toBe(800);
    expect(analysis.gray.height).toBe(450);
    // findSeries only uses colour when its planes match the ink pass exactly.
    expect(analysis.color.width).toBe(analysis.gray.width);
    expect(analysis.color.height).toBe(analysis.gray.height);
  });

  test("carries the found surface into the ink pass and the board", () => {
    expect(analysis.surface.confidence).toBeGreaterThanOrEqual(0.45);
    expect(analysis.ink.surface).toBe(analysis.surface);
    const truth = LAPTOP_LINE_CHART.truth.surface!;
    const scale = analysis.gray.width / scene.width;
    const expected = { x: truth.x * scale, y: truth.y * scale, w: truth.w * scale, h: truth.h * scale };
    expect(surfaceIoU(analysis.surface.rect, expected)).toBeGreaterThanOrEqual(0.9);
  });

  test("reads the laptop chart without chrome leaks or invented ticks", () => {
    expect(analysis.board.found).toBe(true);
    expect(analysis.board.kind).toBe("graph");
    expect(predictedYTicks(analysis.board).sort((a, b) => a - b)).toEqual([10, 20, 30, 40, 50]);
    expect(chromeLeakCount(analysis.board, LAPTOP_LINE_CHART.truth)).toBe(0);
    expect(fabricatedTickValues(analysis.board, LAPTOP_LINE_CHART.truth)).toEqual([]);
    expect(seriesAccuracy(analysis.board, LAPTOP_LINE_CHART.truth)).toBeGreaterThanOrEqual(0.95);
    expect(analysis.board.summary).toContain("Mon 10");
  });

  test("keeps a real 1599x899 photo's aspect and reads it", () => {
    const rgba = resize(rendered.data, rendered.width, rendered.height, PHOTO_W, PHOTO_H);
    const sx = PHOTO_W / rendered.width;
    const sy = PHOTO_H / rendered.height;
    const photoDetections = detections.map((d) => ({
      ...d,
      quad: d.quad.map((p) => ({ x: p.x * sx, y: p.y * sy })) as typeof d.quad,
    }));
    const photo = analyzePixels(rgba, PHOTO_W, PHOTO_H, photoDetections, INK_SIDE);

    // 1599x899 downscales to 800x450, not to a squeezed square.
    expect(photo.gray.width).toBe(800);
    expect(photo.gray.height).toBe(450);
    expect(Math.abs(photo.gray.width / photo.gray.height - PHOTO_W / PHOTO_H)).toBeLessThan(0.01);
    expect(photo.color.width).toBe(photo.gray.width);
    expect(photo.color.height).toBe(photo.gray.height);

    // The surface is found in the small copy; map it back to photo pixels.
    expect(photo.surface.confidence).toBeGreaterThanOrEqual(0.45);
    const backX = PHOTO_W / photo.gray.width;
    const backY = PHOTO_H / photo.gray.height;
    const predicted = { x: photo.surface.rect.x * backX, y: photo.surface.rect.y * backY, w: photo.surface.rect.w * backX, h: photo.surface.rect.h * backY };
    const truth = LAPTOP_LINE_CHART.truth.surface!;
    const expected = { x: truth.x * sx, y: truth.y * sy, w: truth.w * sx, h: truth.h * sy };
    expect(surfaceIoU(predicted, expected)).toBeGreaterThanOrEqual(0.85);

    expect(photo.board.found).toBe(true);
    expect(photo.board.kind).toBe("graph");
    expect(predictedYTicks(photo.board).sort((a, b) => a - b)).toEqual([10, 20, 30, 40, 50]);
    expect(chromeLeakCount(photo.board, LAPTOP_LINE_CHART.truth)).toBe(0);
    expect(fabricatedTickValues(photo.board, LAPTOP_LINE_CHART.truth)).toEqual([]);
    expect(seriesAccuracy(photo.board, LAPTOP_LINE_CHART.truth)).toBeGreaterThanOrEqual(0.95);

    // Board geometry stays normalised to 0-1000 whatever the photo's size.
    for (const line of photo.board.lines) {
      for (const point of line.points) {
        expect(point.x).toBeGreaterThanOrEqual(0);
        expect(point.x).toBeLessThanOrEqual(1000);
        expect(point.y).toBeGreaterThanOrEqual(0);
        expect(point.y).toBeLessThanOrEqual(1000);
      }
    }
  }, 30_000);
});
