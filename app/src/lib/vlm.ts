// Live on-device Vision-Language Model (VLM) refinement engine using Liquid AI
// LFM 2.5 VL 450M via react-native-executorch.
//
// Runs automatically in the background right after a board is captured (using
// the model already downloaded upfront by VlmProvider), inspecting the actual
// board photo with a strict, compact JSON schema to:
// 1. Classify any STEM board (graph, 3D solid, 2D geometry, flowchart, circuit, formula, diagram).
// 2. Verify & fix OCR scale/label misreads (e.g. "of" -> "0.5", "0.17" -> "0.1", "0.27" -> "0.2").
// 3. Feed verified corrections back into buildBoard() so RabaCanvas itself upgrades live.
// 4. Produce a clean, grounded Indonesian STEM explanation without prompt parroting.

import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import jpeg from "jpeg-js";
import { createLLMChatSession, download, models, type LLMChatSession } from "react-native-executorch";
import type { ImageBuffer } from "react-native-executorch/cv";
import type { Board } from "./board";
import { forget } from "./read-board";
import { NUMBER, type Text, type VlmRefinementInput } from "./vision/scene";

const VLM_SIDE = 384; // compact vision input for fast, low-RAM mobile inference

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

// Compact English system prompt prevents 450M prompt-echoing while forcing
// structured JSON output + clean natural Indonesian in `summaryId`.
const SYSTEM_PROMPT =
  "You inspect a STEM whiteboard/paper photo directly. OCR hints may have handwriting errors (e.g. '0.5' read as 'of', '0.1' read as '0.17'). Output ONLY valid JSON matching the schema. Write summaryId in clear, natural Indonesian (2-3 sentences). Never repeat prompt instructions.";

export function buildVlmRefinePrompt(board: Board, texts: Text[]): string {
  const tokens = texts
    .map((t) => t.text.trim())
    .filter(Boolean)
    .slice(0, 18);
  const curves = board.lines.filter((l) => l.role === "curve").length;
  const shapes = board.marks.filter((m) => m.kind === "shape").length;
  const pts = board.marks.filter((m) => m.kind === "point").length;
  return [
    `OCR tokens: [${tokens.join(", ")}]`,
    `CV hint: ${board.kind} (${curves} curves, ${shapes} shapes, ${pts} points)`,
    'Return JSON ONLY: {"kind":"graph|3d_solid|2d_geometry|flowchart|circuit|formula|diagram","title":"...","xName":null,"yName":null,"xTicks":[],"yTicks":[],"ocrFixes":{},"summaryId":"..."}',
  ].join("\n");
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
  if (typeof parsed.title === "string" && parsed.title.trim().length > 1 && parsed.title.trim().length <= 48) {
    out.title = parsed.title.trim();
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
    const s = parsed.summaryId.replace(/[*#`_]+/g, "").replace(/\s+/g, " ").trim();
    const looksEcho = /tekan terbuka|return json|ocr tokens|cv hint/i.test(s);
    if (s.length >= 12 && !looksEcho) out.summaryId = s;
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

// Runs a fast, memory-safe structured vision refinement pass with LFM 2.5 VL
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
        maxNewTokens: 180,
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
