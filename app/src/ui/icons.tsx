// In-house icons (24 grid, 2 px round strokes), the same paths as the Figma
// "Icons" frame. The teal point only appears on the Raba and Sorot icons.

import type { ReactNode } from "react";
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from "react-native-svg";
import { t } from "./theme";

type Draw = (c: string) => ReactNode;
const line = { strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", fill: "none" } as const;

const ICONS = {
  back: (c) => <Path d="M15 5l-7 7 7 7" stroke={c} {...line} />,
  close: (c) => <Path d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke={c} {...line} />,
  settings: (c) => (
    <>
      <Path d="M4 7.5h8.5M18.5 7.5H20M4 16.5h1.5M11.5 16.5H20" stroke={c} {...line} />
      <Circle cx={15.5} cy={7.5} r={2.5} stroke={c} {...line} />
      <Circle cx={8.5} cy={16.5} r={2.5} stroke={c} {...line} />
    </>
  ),
  camera: (c) => (
    <>
      <Path d="M4 8.5a2 2 0 0 1 2-2h1.8l1.4-2h5.6l1.4 2H18a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" stroke={c} {...line} />
      <Circle cx={12} cy={12.8} r={3.3} stroke={c} {...line} />
    </>
  ),
  "camera-off": (c) => <Path d="M9.2 4.5h5.6l1.4 2H18a2 2 0 0 1 2 2v7.5M20 19H6a2 2 0 0 1-2-2V8.5a2 2 0 0 1 2-2M3 3l18 18" stroke={c} {...line} />,
  mic: (c) => (
    <>
      <Rect x={9} y={3.5} width={6} height={11} rx={3} stroke={c} {...line} />
      <Path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" stroke={c} {...line} />
    </>
  ),
  stop: (c) => <Rect x={6.5} y={6.5} width={11} height={11} rx={2.5} fill={c} />,
  tone: (c) => <Path d="M4 10h3l4.5-4v12L7 14H4zM15.5 9.2a4 4 0 0 1 0 5.6M18.3 6.6a7.6 7.6 0 0 1 0 10.8" stroke={c} {...line} />,
  vibrate: (c) => (
    <>
      <Rect x={8} y={4} width={8} height={16} rx={2} stroke={c} {...line} />
      <Path d="M4.5 9l-1.5 1.5L4.5 12 3 13.5 4.5 15M19.5 9l1.5 1.5-1.5 1.5 1.5 1.5-1.5 1.5" stroke={c} {...line} />
    </>
  ),
  summary: (c) => (
    <>
      <Path d="M4 6.5h11M4 11.5h8M4 16.5h6" stroke={c} {...line} />
      <Path d="M15.5 12.5l5 3.25-5 3.25z" stroke={c} {...line} fill={c} />
    </>
  ),
  prev: (c) => <Path d="M17 6l-6 6 6 6M7.5 6v12" stroke={c} {...line} />,
  next: (c) => <Path d="M7 6l6 6-6 6M16.5 6v12" stroke={c} {...line} />,
  warning: (c) => (
    <>
      <Path d="M10.3 4.6L3.4 17a2 2 0 0 0 1.7 3h13.8a2 2 0 0 0 1.7-3L13.7 4.6a2 2 0 0 0-3.4 0zM12 9.5v4" stroke={c} {...line} />
      <Circle cx={12} cy={16.8} r={1.1} fill={c} />
    </>
  ),
  retake: (c) => (
    <>
      <Path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4h-4" stroke={c} {...line} />
      <Circle cx={12} cy={12} r={2.2} stroke={c} {...line} />
    </>
  ),
  image: (c) => (
    <>
      <Rect x={3.5} y={4.5} width={17} height={15} rx={2.5} stroke={c} {...line} />
      <Circle cx={8.8} cy={9.6} r={1.5} stroke={c} {...line} />
      <Path d="M4.5 17.5l4.4-4.4a1.6 1.6 0 0 1 2.2 0l1.9 1.9a1.6 1.6 0 0 0 2.2 0l1.2-1.2a1.6 1.6 0 0 1 2.2 0l1.9 1.9" stroke={c} {...line} />
    </>
  ),
  "text-size": (c) => <Path d="M3 18.5L8 6l5 12.5M4.8 14h6.4M14.5 18.5l3.25-7.5L21 18.5M15.6 16h4.3" stroke={c} {...line} />,
  ready: (c) => (
    <>
      <Circle cx={12} cy={12} r={8.5} stroke={c} {...line} />
      <Path d="M8.5 12.2l2.4 2.4 4.6-4.8" stroke={c} {...line} />
    </>
  ),
  spoken: (c) => (
    <>
      <Path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-7l-4.5 3.5v-3.5H5A1.5 1.5 0 0 1 3.5 15V7A1.5 1.5 0 0 1 5 5.5z" stroke={c} {...line} />
      <Circle cx={8} cy={11} r={1.2} fill={c} />
      <Circle cx={12} cy={11} r={1.2} fill={c} />
      <Circle cx={16} cy={11} r={1.2} fill={c} />
    </>
  ),
  arrow: (c) => <Path d="M5 12h14M13 6l6 6-6 6" stroke={c} {...line} />,
  download: (c) => <Path d="M12 4v12M6.5 10.5L12 16l5.5-5.5M5 20h14" stroke={c} {...line} />,
  lock: (c) => (
    <>
      <Rect x={5} y={10.5} width={14} height={9.5} rx={2.5} stroke={c} {...line} />
      <Path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" stroke={c} {...line} />
    </>
  ),
  chevron: (c) => <Path d="M9 6l6 6-6 6" stroke={c} {...line} />,
  raba: (c) => (
    <>
      <Path d="M2.5 17.5C7 16.8 8.6 8.5 12 8.5s5 7 9.5 7" stroke={c} {...line} />
      <Circle cx={12} cy={8.3} r={2.6} fill={t.point} stroke="#FFFFFF" strokeWidth={1.6} />
    </>
  ),
  sorot: (c) => (
    <>
      <Rect x={3} y={5} width={18} height={14} rx={3} stroke={c} {...line} />
      <Path d="M7 10h10M7 14h5" stroke={c} {...line} />
      <Circle cx={16} cy={14} r={2.3} fill={t.point} stroke="#FFFFFF" strokeWidth={1.6} />
    </>
  ),
} satisfies Record<string, Draw>;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 22, color = t.text1 }: { name: IconName; size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false} importantForAccessibility="no">
      {ICONS[name](color)}
    </Svg>
  );
}

// The logo, rebuilt from the measured artwork. On a dark surface the tile is
// lifted to #1E293B so it does not vanish into the navy background.
export function Logo({ size = 38, on = "dark" }: { size?: number; on?: "dark" | "light" }) {
  // Traced from the original logo; scripts/make-icons.py draws the same path
  // for the launcher icon and splash.
  const curve = "M-2 68.6 C20 67.4 35.5 24.1 59.1 24.1 C77.3 24.1 91 55.3 102 57.4";
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessible={false} importantForAccessibility="no">
      <Defs>
        <ClipPath id="tile">
          <Rect width={100} height={100} rx={22} />
        </ClipPath>
      </Defs>
      <G clipPath="url(#tile)">
        <Rect width={100} height={100} fill={on === "dark" ? "#1E293B" : "#0F172A"} />
        <Path d={`${curve} V102 H-2Z`} fill="#2563EB" />
        <Path d={curve} stroke="#FFFFFF" strokeWidth={10} strokeLinecap="round" fill="none" />
      </G>
      <Circle cx={59.1} cy={24.1} r={7.2} fill="#14B8A6" stroke="#FFFFFF" strokeWidth={3} />
    </Svg>
  );
}
