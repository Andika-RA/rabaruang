// Design tokens from the Figma "Color" variables (Dark and Light modes).
// docs/design/redesign.md explains each role; the values must match Figma.

export type Scheme = "dark" | "light";

const dark = {
  bg: "#0F172A",
  recess: "#0A1120",
  surface: "#162033",
  fill: "rgba(255,255,255,0.06)",
  line: "rgba(255,255,255,0.08)",
  lineStrong: "rgba(255,255,255,0.12)",
  text1: "#F8FAFC",
  text2: "#CBD5E1",
  text3: "#94A3B8",
  text4: "#64748B",
  primary: "#2563EB",
  primaryRing: "#1D4ED8",
  primaryText: "#60A5FA",
  onPrimary: "#FFFFFF",
  point: "#14B8A6",
  pointText: "#5EEAD4",
  chipTealBg: "rgba(20,184,166,0.14)",
  chipTealRing: "rgba(45,212,191,0.22)",
  chipTealText: "#CCFBF1",
  chipAmberText: "#FEF3C7",
  chipRedText: "#FEE2E2",
  warn: "#F59E0B",
  warnText: "#FCD34D",
  warnBg: "rgba(245,158,11,0.10)",
  warnRing: "rgba(245,158,11,0.25)",
  dangerText: "#FCA5A5",
  dangerBg: "rgba(239,68,68,0.10)",
  dangerRing: "rgba(239,68,68,0.28)",
  graphAxis: "#94A3B8",
  graphGrid: "rgba(255,255,255,0.045)",
  graphCurve: "#3B82F6",
  graphGlow: "rgba(37,99,235,0.28)",
  labelBg: "#1E293B",
  labelRing: "rgba(255,255,255,0.14)",
  talkback: "#22C55E",
};

export type Tokens = typeof dark;

const light: Tokens = {
  bg: "#F8FAFC",
  recess: "#FFFFFF",
  surface: "#FFFFFF",
  fill: "rgba(15,23,42,0.04)",
  line: "rgba(15,23,42,0.10)",
  lineStrong: "rgba(15,23,42,0.14)",
  text1: "#0F172A",
  text2: "#334155",
  text3: "#475569",
  text4: "#64748B",
  primary: "#2563EB",
  primaryRing: "#1D4ED8",
  primaryText: "#2563EB",
  onPrimary: "#FFFFFF",
  point: "#14B8A6",
  pointText: "#0F766E",
  chipTealBg: "rgba(15,118,110,0.10)",
  chipTealRing: "rgba(15,118,110,0.25)",
  chipTealText: "#0F766E",
  chipAmberText: "#92400E",
  chipRedText: "#B91C1C",
  warn: "#F59E0B",
  warnText: "#B45309",
  warnBg: "rgba(245,158,11,0.10)",
  warnRing: "rgba(180,83,9,0.30)",
  dangerText: "#B91C1C",
  dangerBg: "rgba(239,68,68,0.08)",
  dangerRing: "rgba(185,28,28,0.30)",
  graphAxis: "#475569",
  graphGrid: "rgba(15,23,42,0.06)",
  graphCurve: "#2563EB",
  graphGlow: "rgba(37,99,235,0.14)",
  labelBg: "#FFFFFF",
  labelRing: "rgba(15,23,42,0.22)",
  talkback: "#22C55E",
};

export const tokens: Record<Scheme, Tokens> = { dark, light };

// The live palette. It is filled in place when the theme changes, and the app
// remounts, so every screen reads the new colours on its next render.
export const t: Tokens = { ...dark };
let version = 0;

export function applyScheme(scheme: Scheme) {
  if (t.bg === tokens[scheme].bg) return;
  Object.assign(t, tokens[scheme]);
  version += 1;
}

// Styles built from the palette, rebuilt once after each theme change.
export function themed<T>(make: () => T): () => T {
  let cache: T | undefined;
  let at = -1;
  return () => {
    if (at !== version || cache === undefined) {
      cache = make();
      at = version;
    }
    return cache;
  };
}

export const font = { ui: "Plus Jakarta Sans", read: "Atkinson Hyperlegible Next" } as const;

// Figma text styles. Letter spacing is in px (RN has no em unit).
export const type = {
  display: { fontFamily: font.ui, fontWeight: "700", fontSize: 28, letterSpacing: -0.84 },
  heading: { fontFamily: font.ui, fontWeight: "700", fontSize: 24, lineHeight: 29, letterSpacing: -0.6 },
  title: { fontFamily: font.ui, fontWeight: "700", fontSize: 20, lineHeight: 25, letterSpacing: -0.4 },
  label: { fontFamily: font.ui, fontWeight: "600", fontSize: 16, lineHeight: 20, letterSpacing: -0.16 },
  body: { fontFamily: font.ui, fontWeight: "500", fontSize: 16, lineHeight: 24 },
  lead: { fontFamily: font.ui, fontWeight: "500", fontSize: 15, lineHeight: 22 },
  small: { fontFamily: font.ui, fontWeight: "500", fontSize: 14, lineHeight: 20 },
  chip: { fontFamily: font.ui, fontWeight: "500", fontSize: 13, lineHeight: 16 },
  kicker: { fontFamily: font.ui, fontWeight: "600", fontSize: 12, letterSpacing: 0.72, textTransform: "uppercase" },
  readout: { fontFamily: font.read, fontWeight: "700", fontSize: 26, lineHeight: 31, letterSpacing: -0.26 },
  caption: { fontFamily: font.read, fontWeight: "500", fontSize: 24, lineHeight: 34 },
  graphLabel: { fontFamily: font.read, fontWeight: "700", fontSize: 15 },
} as const;

// WCAG 2.x contrast ratio between two opaque #RRGGBB colours.
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

// "Glass" for controls that float over the camera picture: a navy tint with a
// thin bright edge, not a real blur (Android cannot blur the camera preview).
// The tint is strong enough that white text stays at 7:1 over a white board;
// with high-contrast text on, it becomes solid (see glassStyle).
export const GLASS = { tint: "#0F172A", alpha: 0.74, edge: "rgba(255,255,255,0.16)", highlight: "rgba(255,255,255,0.28)" } as const;

// `fg` at `alpha` over `bg`, as an opaque #RRGGBB.
export function blend(fg: string, alpha: number, bg: string): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  return `#${[1, 3, 5]
    .map((i) => Math.round(ch(fg, i) * alpha + ch(bg, i) * (1 - alpha)))
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")}`;
}
