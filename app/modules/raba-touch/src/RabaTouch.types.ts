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
  // What TalkBack says on the board itself, before its parts.
  hostLabel: string;
  // id: the part under the finger ("" for none), decided natively with
  // TalkBack's rules so both always agree.
  onExplore: (event: { nativeEvent: { x: number; y: number; id: string; source: "touch" | "hover" } }) => void;
  onTouching: (event: { nativeEvent: { down: boolean } }) => void;
  // id "" when TalkBack's focus leaves the board.
  onFocusNode: (event: { nativeEvent: { id: string } }) => void;
  style?: StyleProp<ViewStyle>;
};
