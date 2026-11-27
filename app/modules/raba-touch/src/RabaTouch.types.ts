import type { StyleProp, ViewStyle } from "react-native";

// One board part, in dp, in TalkBack's swipe order. A line carries its points
// flattened (x0, y0, x1, y1, …); a mark carries its centre and size.
export type RabaNode = {
  id: string;
  label: string;
  kind: "line" | "mark";
  role?: "axis" | "curve" | "link";
  points?: number[];
  x?: number;
  y?: number;
  w?: number;
  h?: number;
};

export type RabaTouchViewProps = {
  nodes: RabaNode[];
  tolerance: number;
  onExplore: (event: { nativeEvent: { x: number; y: number; source: "touch" | "hover" } }) => void;
  onTouching: (event: { nativeEvent: { down: boolean } }) => void;
  onFocusNode: (event: { nativeEvent: { id: string; activated?: boolean } }) => void;
  style?: StyleProp<ViewStyle>;
};
