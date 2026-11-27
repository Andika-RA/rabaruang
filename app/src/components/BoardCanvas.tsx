import { Image, StyleSheet, View } from "react-native";
import Svg, { Polygon, Polyline, Rect } from "react-native-svg";
import { isLine, type BoardElement, type View as BoardView } from "../lib/board";

const ROLE_COLOR = { axis: "#1d4ed8", curve: "#ea580c", link: "#7c3aed" } as const;

// The photo with what the phone found drawn on top, for sighted testers.
export function BoardCanvas(props: {
  photoUri: string | null;
  view: BoardView;
  width: number;
  height: number;
  active: BoardElement | null;
  showInk: boolean;
}) {
  const { photoUri, view, width, height, active, showInk } = props;
  return (
    <View style={{ width, height, backgroundColor: "#f8fafc" }} accessible={false} importantForAccessibility="no-hide-descendants">
      {photoUri ? <Image source={{ uri: photoUri }} style={{ width, height }} resizeMode="stretch" /> : null}
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        {view.lines.map((line) => {
          const on = active && isLine(active) && active.id === line.source.id;
          if (!showInk && !on) return null;
          return (
            <Polyline
              key={line.source.id}
              points={line.points.map((p) => `${p.x},${p.y}`).join(" ")}
              fill="none"
              stroke={on ? "#facc15" : ROLE_COLOR[line.source.role]}
              strokeWidth={on ? 8 : 4}
              strokeOpacity={0.85}
              strokeLinejoin="round"
            />
          );
        })}
        {view.marks.map((mark) => {
          const on = active && !isLine(active) && active.id === mark.source.id;
          if (!showInk && !on) return null;
          const unsure = mark.source.spoken === "Tulisan tidak terbaca";
          const paint = {
            fill: on ? "rgba(250, 204, 21, 0.35)" : "none",
            stroke: on ? "#facc15" : unsure ? "#dc2626" : "#16a34a",
            strokeWidth: on ? 5 : 3,
          };
          return mark.outline ? (
            <Polygon key={mark.source.id} points={mark.outline.map((p) => `${p.x},${p.y}`).join(" ")} strokeLinejoin="round" {...paint} />
          ) : (
            <Rect key={mark.source.id} x={mark.x - mark.w / 2} y={mark.y - mark.h / 2} width={mark.w} height={mark.h} {...paint} />
          );
        })}
        {showInk
          ? view.labels.map((label, i) => (
              <Rect key={`l${i}`} x={label.x - label.w / 2} y={label.y - label.h / 2} width={label.w} height={label.h} fill="none" stroke="#16a34a" strokeWidth={3} />
            ))
          : null}
      </Svg>
    </View>
  );
}
