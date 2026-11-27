// The student's settings. Parsing is kept free of native modules so it can be
// tested; the file itself is read and written in use-prefs.ts.

export type Prefs = {
  // Opened straight away next launch. null: not chosen yet, so the first pick
  // is remembered; "ask": the student wants to choose every time.
  mode: "raba" | "sorot" | "ask" | null;
  theme: "system" | "dark" | "light";
  captionSize: number; // Sorot caption size, 20–48
  tone: boolean;
  vibrate: boolean;
  autoSummary: boolean; // speak the summary when a board is read
  tutorialSeen: boolean;
};

export const DEFAULT_PREFS: Prefs = { mode: null, theme: "system", captionSize: 28, tone: true, vibrate: true, autoSummary: true, tutorialSeen: false };

const pick = <T,>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);
const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);

export function parsePrefs(text: string | null): Prefs {
  let raw: unknown;
  try {
    raw = text ? JSON.parse(text) : null;
  } catch {
    return DEFAULT_PREFS;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return DEFAULT_PREFS;
  const r = raw as Record<keyof Prefs, unknown>;
  const size = typeof r.captionSize === "number" && Number.isFinite(r.captionSize) ? r.captionSize : DEFAULT_PREFS.captionSize;
  return {
    mode: pick(r.mode, ["raba", "sorot", "ask", null] as const, DEFAULT_PREFS.mode),
    theme: pick(r.theme, ["system", "dark", "light"] as const, DEFAULT_PREFS.theme),
    captionSize: Math.round(Math.min(48, Math.max(20, size))),
    tone: bool(r.tone, DEFAULT_PREFS.tone),
    vibrate: bool(r.vibrate, DEFAULT_PREFS.vibrate),
    autoSummary: bool(r.autoSummary, DEFAULT_PREFS.autoSummary),
    tutorialSeen: bool(r.tutorialSeen, DEFAULT_PREFS.tutorialSeen),
  };
}
