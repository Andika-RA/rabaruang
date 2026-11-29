// Provider-agnostic Vision Enhancer slot for RabaRuang.
//
// The offline pipeline runs pure CV preprocessing + PP-OCRv6 with no local
// VLM download and no CPU hang. An enhancer registered through
// setVisionEnhancer() may add general-STEM hints, but it stays optional and
// outside the offline CV/OCR/RabaCanvas pipeline. This module itself performs
// no I/O: it only defines the contract and the pure refinement parser.

import { isBoardKind, type Board } from "./board";
import { NUMBER, type Text, type VlmRefinementInput } from "./vision/scene";

export type VisionEnhanceOptions = {
  photoUri: string;
  board: Board;
  texts: Text[];
  signal?: AbortSignal;
};

export interface VisionEnhancer {
  readonly name: string;
  isAvailable(): boolean;
  enhance(opts: VisionEnhanceOptions): Promise<VlmRefinementInput | null>;
}

let activeEnhancer: VisionEnhancer | null = null;

export function setVisionEnhancer(enhancer: VisionEnhancer | null) {
  activeEnhancer = enhancer;
}

export function getActiveVisionEnhancer(): VisionEnhancer | null {
  return activeEnhancer && activeEnhancer.isAvailable() ? activeEnhancer : null;
}

export const VISION_SYSTEM_PROMPT =
  "You are a STEM vision interpreter for blind students. Inspect the captured photo directly: it can be a graph, 3D solid (bangun ruang), 2D geometry, flowchart, physics/circuit diagram, formula, or any line sketch. OCR hints may have handwriting errors. Output ONLY valid JSON matching the schema. Write title, subject, summaryId (2-3 clear sentences), and insightsId (2-4 concise bullet strings explaining parts, lines, labels, and STEM meaning) in natural Indonesian. Only fill xTicks/yTicks/xName/yName if it is a coordinate graph. Never repeat instructions.";

export function buildVlmRefinePrompt(board: Board, texts: Text[]): string {
  const tokens = texts
    .map((t) => t.text.trim())
    .filter(Boolean)
    .slice(0, 20);
  const axes = board.lines.filter((l) => l.role === "axis").length;
  const curves = board.lines.filter((l) => l.role === "curve").length;
  const links = board.lines.filter((l) => l.role === "link").length;
  const shapes = board.marks.filter((m) => m.kind === "shape").map((m) => m.shape?.name || m.label);
  const pts = board.marks.filter((m) => m.kind === "point").length;
  return [
    `OCR tokens: [${tokens.join(", ")}]`,
    `CV strokes: ${axes} axes, ${curves} curves, ${links} straight lines, ${shapes.length} shapes (${shapes.slice(0, 5).join(", ")}), ${pts} points`,
    'Return JSON ONLY: {"kind":"graph|3d_solid|2d_geometry|flowchart|circuit|formula|diagram","title":"...","subject":"...","summaryId":"...","insightsId":["..."],"xName":null,"yName":null,"xTicks":[],"yTicks":[],"ocrFixes":{}}',
  ].join("\n");
}

const ECHO_RE = /tekan terbuka|return json|ocr tokens|cv strokes|you are a stem/i;

function cleanLine(s: string): string {
  return s.replace(/[*#`_]+/g, "").replace(/^[-•]\s*/, "").replace(/\s+/g, " ").trim();
}

// Strips <think> tags, markdown fences, and extracts + validates JSON safely.
// This is a hints-only contract: marks stay owned by the board builder, so
// there is no box -> shape field here to normalize, and every kind is checked
// against the one board vocabulary.
export function parseVlmRefinement(raw: string, originalTexts: Text[]): VlmRefinementInput | null {
  const cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```(?:json)?/gi, "")
    .replace(/```/g, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }

  const out: VlmRefinementInput = {};
  if (isBoardKind(parsed.kind)) {
    out.kind = parsed.kind;
  }
  if (typeof parsed.title === "string") {
    const title = cleanLine(parsed.title);
    if (title.length > 1 && title.length <= 56 && !ECHO_RE.test(title)) out.title = title;
  }
  if (typeof parsed.subject === "string") {
    const subject = cleanLine(parsed.subject);
    if (subject.length > 2 && subject.length <= 96 && !ECHO_RE.test(subject)) out.subject = subject;
  }
  if (parsed.xName === null) out.xName = null;
  else if (typeof parsed.xName === "string" && parsed.xName.trim().length > 0 && parsed.xName.trim().length <= 24) {
    out.xName = parsed.xName.trim();
  }
  if (parsed.yName === null) out.yName = null;
  else if (typeof parsed.yName === "string" && parsed.yName.trim().length > 0 && parsed.yName.trim().length <= 24) {
    out.yName = parsed.yName.trim();
  }

  if (Array.isArray(parsed.xTicks)) {
    const valid = parsed.xTicks.map((v) => String(v).trim()).filter((v) => NUMBER.test(v));
    if (valid.length >= 2) out.xTicks = valid;
  }
  if (Array.isArray(parsed.yTicks)) {
    const valid = parsed.yTicks.map((v) => String(v).trim()).filter((v) => NUMBER.test(v));
    if (valid.length >= 2) out.yTicks = valid;
  }

  if (parsed.ocrFixes && typeof parsed.ocrFixes === "object" && !Array.isArray(parsed.ocrFixes)) {
    const known = new Set(originalTexts.map((t) => t.text.trim().toLowerCase()));
    const fixes: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed.ocrFixes as Record<string, unknown>)) {
      const key = k.trim();
      const val = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
      if (key && val && key !== val && known.has(key.toLowerCase())) {
        fixes[key] = val;
      }
    }
    if (Object.keys(fixes).length) out.ocrFixes = fixes;
  }

  if (typeof parsed.summaryId === "string") {
    const s = cleanLine(parsed.summaryId);
    if (s.length >= 12 && !ECHO_RE.test(s)) out.summaryId = s;
  }

  if (Array.isArray(parsed.insightsId)) {
    const lines = parsed.insightsId
      .filter((item): item is string => typeof item === "string")
      .map(cleanLine)
      .filter((s) => s.length >= 6 && s.length <= 220 && !ECHO_RE.test(s))
      .slice(0, 4);
    if (lines.length) out.insightsId = lines;
  }

  return Object.keys(out).length ? out : null;
}

export async function enhanceBoardWithVision(opts: VisionEnhanceOptions): Promise<VlmRefinementInput | null> {
  const enhancer = getActiveVisionEnhancer();
  if (!enhancer || opts.signal?.aborted) return null;
  return enhancer.enhance(opts);
}
