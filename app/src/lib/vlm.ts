// Live on-device Vision-Language Model (VLM) engine using Liquid AI LFM 2.5
// VL 450M via react-native-executorch.
//
// Runs automatically in the background right after ANY STEM board/photo is
// captured (using weights downloaded upfront by VlmProvider), inspecting the
// actual image directly to:
// 1. Identify any STEM visual: graphs, 3D solids (bangun ruang), 2D geometry,
//    flowcharts, circuits/physics diagrams, formulas, or general line drawings.
// 2. Verify & fix OCR misreads (axis scales, dimensions, labels, symbols).
// 3. Feed verified semantic structure + Indonesian insights back into
//    buildBoard() so both RabaCanvas and the interpretation panel upgrade live.

import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import jpeg from "jpeg-js";
import { createLLMChatSession, download, models, type LLMChatSession } from "react-native-executorch";
import type { ImageBuffer } from "react-native-executorch/cv";
import type { Board } from "./board";
import { forget } from "./read-board";
import { NUMBER, type Text, type VlmRefinementInput } from "./vision/scene";

const VLM_SIDE = 256; // compact vision input for fast, low-RAM mobile inference

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function decodeBase64(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let o = 0;
  for (let i = 0; i < clean.length; i++) {
    value = (value << 6) | BASE64.indexOf(clean[i]!);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (value >> bits) & 0xff;
    }
  }
  return out.subarray(0, o);
}

const VALID_KINDS = new Set(["graph", "3d_solid", "2d_geometry", "flowchart", "circuit", "formula", "diagram"]);

// Compact English system prompt prevents 450M prompt-echoing while guiding the
// model to interpret ANY STEM drawing (not just graphs) into structured JSON
// with clear, natural Indonesian explanations for blind/low-vision students.
const SYSTEM_PROMPT =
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
  if (typeof parsed.kind === "string" && VALID_KINDS.has(parsed.kind)) {
    out.kind = parsed.kind as VlmRefinementInput["kind"];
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

  // Only accept ocrFixes whose source token actually exists in the OCR output.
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

async function loadCompactImageBuffer(uri: string): Promise<ImageBuffer> {
  const ctx = ImageManipulator.manipulate(uri);
  ctx.resize({ width: VLM_SIDE, height: null });
  const saved = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.82, base64: true });
  forget(saved.uri);
  const decoded = jpeg.decode(decodeBase64(saved.base64!), { useTArray: true, formatAsRGBA: true });
  const rgba = new Uint8Array(decoded.data.buffer, decoded.data.byteOffset, decoded.data.byteLength);
  return { data: rgba, width: decoded.width, height: decoded.height, format: "rgba", layout: "hwc" };
}

export type VlmRefineOptions = {
  model?: Awaited<ReturnType<typeof download>> | null;
  photoUri: string;
  board: Board;
  texts: Text[];
  signal?: AbortSignal;
};

// Runs a fast, memory-safe general-STEM structured vision pass with LFM 2.5 VL
// 450M and immediately disposes the native session in `finally` to free RAM.
export async function refineBoardWithLocalVlm(opts: VlmRefineOptions): Promise<VlmRefinementInput | null> {
  const { photoUri, board, texts, signal } = opts;
  if (signal?.aborted) return null;

  const model = opts.model ?? (await download(models.llm.LFM2_5_VL_450M.DEFAULT, { signal }));
  if (signal?.aborted) return null;

  const image = await loadCompactImageBuffer(photoUri);
  if (signal?.aborted) return null;

  let session: LLMChatSession | null = null;
  const abortHandler = () => {
    try {
      session?.stop();
    } catch {
      // Ignore stop errors if already idle.
    }
  };
  signal?.addEventListener("abort", abortHandler);

  try {
    session = await createLLMChatSession(model, {
      initialMessages: [{ role: "system", content: SYSTEM_PROMPT }],
      generationConfig: {
        temperature: 0.1,
        maxNewTokens: 160,
        prefillLen: 128,
      },
    });
    if (signal?.aborted) return null;

    let raw = "";
    const prompt = buildVlmRefinePrompt(board, texts);
    const turn = await session.sendMessage([{ kind: "image", image }, prompt], (token) => {
      raw += token;
    });
    const finalMsg = turn.messages[turn.messages.length - 1]?.content;
    const text = typeof finalMsg === "string" && finalMsg.trim() ? finalMsg : raw;
    return parseVlmRefinement(text, texts);
  } finally {
    signal?.removeEventListener("abort", abortHandler);
    try {
      session?.dispose();
    } catch {
      // Best-effort native cleanup.
    }
  }
}
