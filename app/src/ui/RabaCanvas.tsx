// The board drawn from what the phone read: grid, axes, curves with a blue glow,
// labelled points, unsure labels as amber dashed boxes, and the teal point
// under the finger. Matches the Figma "RabaCanvas" component.
// A newly read board draws itself: the lines trace in, then the labels fade
// in, so a sighted helper sees the phone has read it. Visual only; TalkBack
// reads the native layer above.

import { memo, useEffect, type ComponentProps } from "react";
import { View } from "react-native";
import Animated, { interpolate, useAnimatedProps, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import Svg, { Circle, G, Line, Polygon, Polyline, Rect, Text as SvgText } from "react-native-svg";
import type { Board, BoardElement, Point, View as BoardView } from "../lib/board";
import { easeOut, useLessMotion } from "./motion";
import { font, t } from "./theme";

const AnimatedPolyline = Animated.createAnimatedComponent(Polyline);
const AnimatedG = Animated.createAnimatedComponent(G);
const DRAW_MS = 700; // the board's one big moment; labels finish by the end

const pts = (points: Point[]) => points.map((p) => `${p.x},${p.y}`).join(" ");
// Keeps a box of the given half size inside 0..max, with a small margin.
const inside = (v: number, half: number, max: number) => Math.min(Math.max(v, half + 6), max - half - 6);
const length = (points: Point[]) => Math.max(1, points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0));

// A polyline that traces in as the drawing progresses from 0 to 1.
function DrawnLine({ points, drawn, ...rest }: { points: Point[]; drawn: SharedValue<number> } & Omit<ComponentProps<typeof Polyline>, "points">) {
  const len = length(points);
  const props = useAnimatedProps(() => ({ strokeDashoffset: len * (1 - drawn.get()) }));
  return <AnimatedPolyline points={pts(points)} strokeDasharray={[len, len]} animatedProps={props} {...rest} />;
}

// Memoised: the drawing only changes with the board, not with the finger.
// board: drawing in follows a new board only, not a new size of the same one.
export const RabaCanvas = memo(function RabaCanvas(props: { board: Board; view: BoardView; width: number; height: number; finger?: Point | null; ring?: BoardElement | null }) {
  const { board, view, width, height, finger, ring } = props;
  const less = useLessMotion();
  const drawn = useSharedValue(less ? 1 : 0);
  useEffect(() => {
    if (less) return drawn.set(1);
    drawn.set(0);
    drawn.set(withTiming(1, { duration: DRAW_MS, easing: easeOut }));
  }, [board, less, drawn]);
  const labels = useAnimatedProps(() => ({ opacity: interpolate(drawn.get(), [0.45, 1], [0, 1], "clamp") }));
  const step = Math.max(28, Math.round(width / 9));
  const cols = Math.ceil(width / step);
  const rows = Math.ceil(height / step);
  return (
    <Svg width={width} height={height}>
      <G>
        {Array.from({ length: cols }, (_, i) => (
          <Line key={`c${i}`} x1={(i + 0.5) * step} y1={0} x2={(i + 0.5) * step} y2={height} stroke={t.graphGrid} strokeWidth={1} />
        ))}
        {Array.from({ length: rows }, (_, i) => (
          <Line key={`r${i}`} x1={0} y1={(i + 0.5) * step} x2={width} y2={(i + 0.5) * step} stroke={t.graphGrid} strokeWidth={1} />
        ))}
      </G>

      {view.lines.map((line) => {
        const p = line.points;
        const on = ring?.id === line.source.id;
        if (line.source.role === "axis") return <DrawnLine key={line.source.id} points={p} drawn={drawn} fill="none" stroke={on ? t.point : t.graphAxis} strokeWidth={on ? 4 : 2.5} strokeLinecap="round" strokeLinejoin="round" />;
        return (
          <G key={line.source.id}>
            <DrawnLine points={p} drawn={drawn} fill="none" stroke={on ? "rgba(20,184,166,0.35)" : t.graphGlow} strokeWidth={14} strokeLinecap="round" strokeLinejoin="round" />
            <DrawnLine points={p} drawn={drawn} fill="none" stroke={on ? t.point : t.graphCurve} strokeWidth={line.source.role === "curve" ? 5 : 3.5} strokeLinecap="round" strokeLinejoin="round" />
          </G>
        );
      })}

      <AnimatedG animatedProps={labels}>
      {view.marks.map((mark) => {
        const m = mark.source;
        if (mark.outline) return <Polygon key={m.id} points={pts(mark.outline)} fill="none" stroke={t.graphCurve} strokeWidth={3} strokeLinejoin="round" />;
        if (m.uncertain) {
          const w = Math.max(34, Math.min(mark.w, 120));
          const x = inside(mark.x, w / 2, width);
          const y = inside(mark.y, 13, height);
          return (
            <G key={m.id}>
              <Rect x={x - w / 2} y={y - 13} width={w} height={26} rx={7} fill="rgba(245,158,11,0.16)" stroke={t.warn} strokeWidth={1.5} strokeDasharray="4 3" />
              <SvgText x={x} y={y + 5.5} fill={t.warnText} fontSize={16} fontWeight="700" fontFamily={font.read} textAnchor="middle">
                ?
              </SvgText>
            </G>
          );
        }
        const label = m.label.length > 14 ? `${m.label.slice(0, 13)}…` : m.label;
        const w = Math.max(28, label.length * 9 + 14);
        const point = m.kind === "point";
        // A point's label sits above it, or below it when the top edge is too close.
        const lx = inside(mark.x, w / 2, width);
        const ly = inside(point ? (mark.y - 38 < 6 ? mark.y + 26 : mark.y - 26) : mark.y, 12, height);
        return (
          <G key={m.id}>
            {point ? <Circle cx={mark.x} cy={mark.y} r={5} fill={t.text1} /> : null}
            <Rect x={lx - w / 2} y={ly - 12} width={w} height={24} rx={7} fill={t.labelBg} stroke={ring?.id === m.id ? t.point : t.labelRing} strokeWidth={ring?.id === m.id ? 2 : 1} />
            <SvgText x={lx} y={ly + 5} fill={t.text1} fontSize={15} fontWeight="700" fontFamily={font.read} textAnchor="middle">
              {label}
            </SvgText>
          </G>
        );
      })}
      </AnimatedG>

      {finger ? (
        <G>
          <Circle cx={finger.x} cy={finger.y} r={30} fill={t.point} fillOpacity={0.08} />
          <Circle cx={finger.x} cy={finger.y} r={20} fill="none" stroke={t.point} strokeOpacity={0.45} strokeWidth={1.5} />
          <Circle cx={finger.x} cy={finger.y} r={9} fill={t.point} stroke="#FFFFFF" strokeWidth={3.5} />
        </G>
      ) : null}
    </Svg>
  );
});

// The teal point under the finger, drawn on its own small layer.
export function FingerPoint({ finger, width, height }: { finger: Point | null; width: number; height: number }) {
  if (!finger) return null;
  return (
    <View style={{ position: "absolute", left: 0, top: 0, width, height }} pointerEvents="none">
      <Svg width={width} height={height}>
        <Circle cx={finger.x} cy={finger.y} r={30} fill={t.point} fillOpacity={0.08} />
        <Circle cx={finger.x} cy={finger.y} r={20} fill="none" stroke={t.point} strokeOpacity={0.45} strokeWidth={1.5} />
        <Circle cx={finger.x} cy={finger.y} r={9} fill={t.point} stroke="#FFFFFF" strokeWidth={3.5} />
      </Svg>
    </View>
  );
}
