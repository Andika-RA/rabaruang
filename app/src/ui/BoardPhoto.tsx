// The board photo for Sorot, with the part the lecturer named ringed in teal:
// a white ring and a navy edge keep it visible on white and black boards, and
// a letter tag means the link never relies on colour alone.

import { Image, View } from "react-native";
import Svg, { Circle, G, Polyline, Rect, Text as SvgText } from "react-native-svg";
import { isLine, type BoardElement, type View as BoardView } from "../lib/board";
import { font, t } from "./theme";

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
          <G>
            <Polyline points={line.points.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#FFFFFF" strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" strokeOpacity={0.9} />
            <Polyline points={line.points.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={t.point} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
          </G>
        ) : null}
        {mark ? (
          <G>
            <Circle cx={mark.x} cy={mark.y} r={r} fill="none" stroke="#0F172A" strokeOpacity={0.85} strokeWidth={9} />
            <Circle cx={mark.x} cy={mark.y} r={r} fill="none" stroke="#FFFFFF" strokeWidth={6} />
            <Circle cx={mark.x} cy={mark.y} r={r} fill="none" stroke={t.point} strokeWidth={3.5} />
            {tag ? (
              <G>
                <Rect x={mark.x + r * 0.7} y={mark.y - r - 6} width={Math.max(30, tag.length * 10 + 16)} height={24} rx={12} fill={t.point} stroke="#FFFFFF" strokeWidth={2} />
                <SvgText x={mark.x + r * 0.7 + Math.max(30, tag.length * 10 + 16) / 2} y={mark.y - r + 10.5} fill="#0F172A" fontSize={14} fontWeight="700" fontFamily={font.read} textAnchor="middle">
                  {tag}
                </SvgText>
              </G>
            ) : null}
          </G>
        ) : null}
      </Svg>
    </View>
  );
}
