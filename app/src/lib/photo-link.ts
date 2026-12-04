// Deep-link helpers: a test photo, and optionally the text reader, can be
// handed to the app through its own scheme, so an automated run never has to
// open the gallery. Kept free of native modules so it can be tested.

export type LinkParams = Record<string, string>;
export type PhotoParams = { photo?: string | string[]; width?: string | string[]; height?: string | string[] };
export type PhotoLink = { uri: string; width?: number; height?: number };

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

function decode(text: string) {
  try {
    return decodeURIComponent(text.replace(/\+/g, " "));
  } catch {
    return text; // a broken escape is left as typed, not thrown at launch
  }
}

// The scheme URL (rabaruang://?a=1&b=2) is not one the platform parsers agree
// on, so the query is split by hand. A repeated key keeps its first value.
export function linkParams(url: string | null | undefined): LinkParams {
  if (!url) return {};
  const start = url.indexOf("?");
  if (start < 0) return {};
  const hash = url.indexOf("#", start);
  const query = url.slice(start + 1, hash < 0 ? undefined : hash);
  const out: LinkParams = {};
  for (const part of query.split("&")) {
    if (!part) continue;
    const eq = part.indexOf("=");
    const key = decode(eq < 0 ? part : part.slice(0, eq));
    if (!key || key in out) continue;
    out[key] = eq < 0 ? "" : decode(part.slice(eq + 1));
  }
  return out;
}

// ?ocr=1 asks for the text reader even on an emulator (see lib/ocr.tsx).
export function ocrRequested(url: string | null | undefined): boolean {
  const value = linkParams(url).ocr?.trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

const side = (value: string | undefined): number | undefined => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
};

// A test photo must be a local file: a link may not point the reader at a
// server, nor at a photo the app otherwise has no business opening.
export function photoFromParams(params: PhotoParams): PhotoLink | null {
  const uri = first(params.photo)?.trim();
  if (!uri || !/^file:\/\/\S+$/i.test(uri)) return null;
  return { uri, width: side(first(params.width)), height: side(first(params.height)) };
}