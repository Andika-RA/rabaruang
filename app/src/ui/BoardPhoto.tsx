// The board photo for Sorot, with the part the lecturer named ringed in teal:
// a white ring and a navy edge keep it visible on white and black boards, and
// a letter tag means the link never relies on colour alone. Each new ring
// closes in on its part, so the eye is pulled to where the lecturer pointed.

import { useEffect, type ReactNode } from "react";
import { Image, View } from "react-native";
import Animated, { useAnimatedProps, useSharedValue, withTiming } from "react-native-reanimated";
import Svg, { Circle, G, Polyline, Rect, Text as SvgText } from "react-native-svg";
import { isLine, type BoardElement, type View as BoardView } from "../lib/board";
import { easeOut, useLessMotion } from "./motion";
import { font, t } from "./theme";

const AnimatedG = Animated.createAnimatedComponent(G);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

// 0 to 1 once on mount: 260 ms, ease-out. Opacity only with less motion.
function useShown() {
  const less = useLessMotion();
  const shown = useSharedValue(0);
  useEffect(() => {
    shown.set(withTiming(1, { duration: less ? 150 : 260, easing: easeOut }));
  }, [shown, less]);
  return { shown, less };
}

function FadeIn({ children }: { children: ReactNode }) {
  const { shown } = useShown();
  const props = useAnimatedProps(() => ({ opacity: shown.get() }));
  return <AnimatedG animatedProps={props}>{children}</AnimatedG>;
}

// A ring that starts a third wider and closes in on the part.
function Ring({ x, y, r, stroke, width, opacity }: { x: number; y: number; r: number; stroke: string; width: number; opacity?: number }) {
  const { shown, less } = useShown();
  const props = useAnimatedProps(() => ({ r: less ? r : r * (1.35 - 0.35 * shown.get()), opacity: shown.get() * (opacity ?? 1) }));
  return <AnimatedCircle cx={x} cy={y} fill="none" stroke={stroke} strokeWidth={width} animatedProps={props} />;
}

export function BoardPhoto(props: { uri: string; view: BoardView; width: number; height: number; ring: BoardElement | null }) {
  const { uri, view, width, height, ring } = props;
  const line = ring && isLine(ring) ? view.lines.find((l) => l.source.id === ring.id) : null;
  const mark = ring && !isLine(ring) ? view.marks.find((m) => m.source.id === ring.id) : null;
  const r = mark ? Math.max(20, Math.min(Math.max(mark.w, mark.h) / 2 + 8, 60)) : 0;
  const tag = mark ? (mark.source.label.length <= 3 ? mark.source.label : "") : "";
  return (
    <View style={{ width, height, borderRadius: 16, overflow: "hidden", borderWidth: 1, borderColor: t.line }} accessible={false} importantForAccessibility="no-hide-descendants">
      <Image source={{ uri }} style={{ width, height }} resizeMode="stretch" />
      <Svg width={width} height={height} style={{ position: "absolute" }}>
        {line ? (
          <FadeIn key={line.source.id}>
            <Polyline points={line.points.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#FFFFFF" strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" strokeOpacity={0.9} />
            <Polyline points={line.points.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={t.point} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
          </FadeIn>
        ) : null}
        {mark ? (
          <G key={mark.source.id}>
            <Ring x={mark.x} y={mark.y} r={r} stroke="#0F172A" opacity={0.85} width={9} />
            <Ring x={mark.x} y={mark.y} r={r} stroke="#FFFFFF" width={6} />
            <Ring x={mark.x} y={mark.y} r={r} stroke={t.point} width={3.5} />
            {tag ? (
              <FadeIn>
                <Rect x={mark.x + r * 0.7} y={mark.y - r - 6} width={Math.max(30, tag.length * 10 + 16)} height={24} rx={12} fill={t.point} stroke="#FFFFFF" strokeWidth={2} />
                <SvgText x={mark.x + r * 0.7 + Math.max(30, tag.length * 10 + 16) / 2} y={mark.y - r + 10.5} fill="#0F172A" fontSize={14} fontWeight="700" fontFamily={font.read} textAnchor="middle">
                  {tag}
                </SvgText>
              </FadeIn>
            ) : null}
          </G>
        ) : null}
      </Svg>
    </View>
  );
}
