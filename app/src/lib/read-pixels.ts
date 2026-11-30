// The native-free core of reading one photo: RGBA pixels in, a Board out.
// read-board.ts wraps this with the camera edit, a second OCR pass along the
// axes, and the timing log, so this part can be tested without a phone.

import type { OcrDetection } from "react-native-executorch";
import type { Board } from "./board";
import { findInk, toColor, toGray, type ColorPlanes, type Gray, type Ink } from "./vision/ink";
import { buildBoard, looksLikeText, splitNumbers, type Text } from "./vision/scene";
import { findSurface, type Surface } from "./vision/surface";

// The ink pass only needs a small copy; the OCR pass uses a larger one.
export const INK_SIDE = 800;

export type PixelAnalysis = {
  gray: Gray;
  color: ColorPlanes;
  surface: Surface;
  texts: Text[];
  ink: Ink;
  board: Board;
};

// The reader's findings as texts in the ink picture's pixels.
export function toTexts(found: OcrDetection[], gray: Gray, scale: number): Text[] {
  return found
    .map((d) => {
      const xs = d.quad.map((p) => p.x * scale);
      const ys = d.quad.map((p) => p.y * scale);
      const left = Math.min(...xs);
      const top = Math.min(...ys);
      return { text: d.text, confidence: d.confidence, rect: { x: left, y: top, w: Math.max(...xs) - left, h: Math.max(...ys) - top } };
    })
    .filter((t) => looksLikeText(t, gray.width, gray.height))
    .flatMap((t) => splitNumbers(t, gray));
}

// One photo's whole offline read: luminance and colour at the same size, the
// readable surface, the ink on it, and the board built from ink + words.
export function analyzePixels(
  rgba: Uint8Array,
  width: number,
  height: number,
  detections: OcrDetection[],
  side = INK_SIDE,
): PixelAnalysis {
  const gray = toGray(rgba, width, height, side);
  // The same side keeps the colour planes aligned with the ink pass pixel for
  // pixel; a different size would silently fall back to an achromatic series.
  const color = toColor(rgba, width, height, side);
  const surface = findSurface(gray);
  const scale = gray.width / width;
  const texts = toTexts(detections, gray, scale);
  const ink = findInk(gray, texts.map((t) => t.rect), surface);
  const board = buildBoard(ink, texts, undefined, { color, surface });
  return { gray, color, surface, texts, ink, board };
}
