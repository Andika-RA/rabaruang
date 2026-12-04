// Core components, matching the Figma "Design system" page. Sizes follow the
// research: 52 dp buttons, 44 dp icon buttons with a 48 dp hit area.

import { useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, { type CSSTransitionProperties } from "react-native-reanimated";
import { Icon, type IconName } from "./icons";
import { appear, EASE_IN_OUT, EASE_OUT, useLessMotion } from "./motion";
import { GLASS, t, themed, tokens, type } from "./theme";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

// Every pressable dips to 97% while held, in 120 ms, so a press feels physical
// the moment the finger lands. Still when the system asks for less motion.
export function Press({ style, onPressIn, onPressOut, ...props }: Omit<PressableProps, "style"> & { style?: StyleProp<ViewStyle> }) {
  const [down, setDown] = useState(false);
  const less = useLessMotion();
  return (
    <AnimatedPressable
      pressRetentionOffset={16}
      {...props}
      onPressIn={(e) => {
        setDown(true);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        setDown(false);
        onPressOut?.(e);
      }}
      style={[style, { transform: [{ scale: down && !less ? 0.97 : 1 }], transitionProperty: "transform", transitionDuration: 120, transitionTimingFunction: EASE_OUT }]}
    />
  );
}

const BUTTON = themed(() => ({
  primary: { bg: t.primary, ring: t.primaryRing, text: t.onPrimary },
  secondary: { bg: t.fill, ring: t.lineStrong, text: t.text1 },
  warn: { bg: t.warnBg, ring: t.warnRing, text: t.warnText },
  danger: { bg: t.dangerBg, ring: t.dangerRing, text: t.dangerText },
  ghost: { bg: "transparent", ring: "transparent", text: t.text3 },
}) as const);

export function Button(props: {
  type: keyof ReturnType<typeof BUTTON>;
  label: string;
  icon?: IconName;
  trailing?: IconName;
  onPress: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  // A button that floats over the camera picture: always glass and white,
  // whatever the theme, like IconButton's onCamera.
  onCamera?: boolean;
}) {
  const c = BUTTON()[props.type];
  const solid = useHighContrast();
  const ink = props.onCamera ? tokens.dark.text1 : c.text;
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: !!props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={[
        styles().button,
        props.onCamera ? glass(solid) : { backgroundColor: c.bg, borderColor: c.ring },
        !props.onCamera && props.type === "primary" && styles().primary,
        props.disabled && styles().disabled,
        props.style,
      ]}
    >
      {props.icon ? <Icon name={props.icon} color={ink} /> : null}
      <Text style={[type.label, { color: ink, textAlign: "center", flexShrink: 1 }]} numberOfLines={2}>
        {props.label}
      </Text>
      {props.trailing ? <Icon name={props.trailing} size={18} color={ink} /> : null}
    </Press>
  );
}

// Whether Android's high-contrast text is on: glass turns solid then.
export function useHighContrast() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isHighTextContrastEnabled().then(setOn, () => setOn(false));
    const sub = AccessibilityInfo.addEventListener("highTextContrastChanged", setOn);
    return () => sub.remove();
  }, []);
  return on;
}

// Glass for controls floating over the camera picture (see GLASS in theme.ts).
function glass(solid: boolean): ViewStyle {
  return solid
    ? { backgroundColor: tokens.dark.surface, borderColor: tokens.dark.text3, borderTopColor: tokens.dark.text3 }
    : { backgroundColor: `rgba(15,23,42,${GLASS.alpha})`, borderColor: GLASS.edge, borderTopColor: GLASS.highlight };
}

export function IconButton(props: { icon: IconName; label: string; onPress: () => void; onCamera?: boolean }) {
  const solid = useHighContrast();
  return (
    <Press accessibilityRole="button" accessibilityLabel={props.label} hitSlop={2} onPress={props.onPress} style={[styles().iconButton, props.onCamera && glass(solid)]}>
      <Icon name={props.icon} color={props.onCamera ? tokens.dark.text1 : t.text1} />
    </Press>
  );
}

// One ping every 2 s while something runs; still when the system asks for less motion.
const PING = {
  "0%": { opacity: 0.7, transform: [{ scale: 1 }] },
  "80%": { opacity: 0, transform: [{ scale: 2.6 }] },
  "100%": { opacity: 0, transform: [{ scale: 2.6 }] },
};
function Pulse({ size = 10 }: { size?: number }) {
  const less = useLessMotion();
  return (
    <View style={{ width: size, height: size }}>
      {less ? null : (
        <Animated.View
          style={[
            styles().ping,
            { width: size, height: size, borderRadius: size },
            { animationName: PING, animationDuration: 2000, animationIterationCount: "infinite", animationTimingFunction: EASE_OUT },
          ]}
        />
      )}
      <Point size={size} />
    </View>
  );
}

// The logo's point: teal with a thin white ring.
export function Point({ size = 10, grey = false }: { size?: number; grey?: boolean }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size,
        backgroundColor: grey ? t.text4 : t.point,
        borderWidth: 1.5,
        borderColor: grey ? t.text2 : "#F0FDFA",
      }}
    />
  );
}

const CHIP = themed(() => ({
  tealPulse: { bg: t.chipTealBg, ring: t.chipTealRing, text: t.chipTealText },
  tealStill: { bg: t.chipTealBg, ring: t.chipTealRing, text: t.chipTealText },
  amber: { bg: "rgba(245,158,11,0.14)", ring: t.warnRing, text: t.chipAmberText },
  red: { bg: "rgba(239,68,68,0.16)", ring: t.dangerRing, text: t.chipRedText },
  neutral: { bg: `rgba(15,23,42,${GLASS.alpha})`, ring: GLASS.edge, text: tokens.dark.text1 },
  off: { bg: t.fill, ring: t.lineStrong, text: t.text2 },
}) as const);
const CHIP_ICON = themed((): Partial<Record<ChipKind, string>> => ({ amber: t.warnText, red: t.dangerText, neutral: tokens.dark.text1 }));
type ChipKind = keyof ReturnType<typeof CHIP>;

// Status chip. Its label is announced politely when it changes.
export function Chip(props: { kind: ChipKind; label: string; icon?: IconName }) {
  const c = CHIP()[props.kind];
  const solid = useHighContrast();
  return (
    // Not a live region: status changes are announced once by the screen, so a
    // background re-read never interrupts a student exploring the board.
    <Animated.View
      accessible
      accessibilityLabel={props.label}
      // A new state shades in, and its label fades in, so the change is seen.
      style={[styles().chip, { backgroundColor: c.bg, borderColor: c.ring }, props.kind === "neutral" && glass(solid), CHIP_FADE]}
    >
      {props.icon ? (
        <Icon name={props.icon} size={15} color={CHIP_ICON()[props.kind] ?? c.text} />
      ) : props.kind === "tealPulse" ? (
        <Pulse />
      ) : (
        <Point grey={props.kind === "off"} />
      )}
      <Animated.Text key={props.label} entering={appear} style={[type.chip, { color: c.text }]} numberOfLines={1}>
        {props.label}
      </Animated.Text>
    </Animated.View>
  );
}
const CHIP_FADE: CSSTransitionProperties = { transitionProperty: ["backgroundColor", "borderColor"], transitionDuration: 200, transitionTimingFunction: EASE_OUT };

export function TopBar(props: { title: string; subtitle?: string; chip?: ReactNode; onBack: () => void }) {
  return (
    <View style={styles().topBar}>
      <IconButton icon="back" label="Kembali" onPress={props.onBack} />
      <View style={{ flex: 1 }}>
        <Text style={[type.title, { color: t.text1 }]} accessibilityRole="header">
          {props.title}
        </Text>
        {props.subtitle ? <Text style={[type.chip, { color: t.text3 }]}>{props.subtitle}</Text> : null}
      </View>
      {props.chip}
    </View>
  );
}

const TONE = themed(() => ({
  default: { bg: t.surface, ring: t.line, kicker: t.text3 },
  warn: { bg: t.warnBg, ring: t.warnRing, kicker: t.warnText },
  teal: { bg: t.chipTealBg, ring: t.chipTealRing, kicker: t.pointText },
  danger: { bg: t.dangerBg, ring: t.dangerRing, kicker: t.dangerText },
}) as const);

// What the app is saying now, in large readable type.
export function ReadoutCard(props: { tone?: keyof ReturnType<typeof TONE>; kicker: string; value: string; detail?: ReactNode; icon?: IconName }) {
  const c = TONE()[props.tone ?? "default"];
  return (
    <View style={[styles().card, { backgroundColor: c.bg, borderColor: c.ring }]}>
      <View style={styles().kickerRow}>
        {props.icon ? <Icon name={props.icon} size={14} color={c.kicker} /> : null}
        <Text style={[type.kicker, { color: c.kicker }]}>{props.kicker}</Text>
      </View>
      <Text style={[type.readout, { color: t.text1, marginTop: 4 }]}>{props.value}</Text>
      {props.detail ? (typeof props.detail === "string" ? <Text style={[type.small, { color: t.text2, marginTop: 6 }]}>{props.detail}</Text> : props.detail) : null}
    </View>
  );
}

// The camera status card. It always sits on the dark camera feed.
export function CameraStatus(props: { tone: "active" | "hint" | "warn"; kicker: string; title: string; detail?: string; busy?: boolean }) {
  // Always on the dark camera feed, whatever the theme.
  const d = tokens.dark;
  const warn = props.tone === "warn";
  const kc = warn ? d.warnText : d.text3;
  const solid = useHighContrast();
  return (
    <View
      // Not a live region: the camera screen speaks each hint once, through
      // TalkBack when it is on, so the two never overlap.
      accessible
      accessibilityLabel={[props.title, props.detail].filter(Boolean).join(". ")}
      style={[styles().card, styles().cameraCard, glass(solid), warn && { borderColor: d.warnRing, borderTopColor: d.warn }]}
    >
      <View style={styles().kickerRow}>
        <Icon name={warn ? "warning" : "spoken"} size={14} color={kc} />
        <Text style={[type.kicker, { color: kc }]}>{props.kicker}</Text>
      </View>
      <View style={[styles().kickerRow, { gap: 12, marginTop: 8 }]}>
        {props.tone === "active" ? <Pulse size={12} /> : null}
        <Text style={[type.title, { color: d.text1, flex: 1 }]}>{props.title}</Text>
      </View>
      {props.busy ? <Busy /> : null}
      {props.detail ? <Text style={[type.small, { color: d.text3, marginTop: props.busy ? 0 : 8 }]}>{props.detail}</Text> : null}
    </View>
  );
}

// Indeterminate bar: reading reports no progress, so none is faked. A still
// bar when the system asks for less motion.
const SWEEP = { from: { transform: [{ translateX: "-100%" }] }, to: { transform: [{ translateX: "286%" }] } }; // the bar is 35% of the track
function Busy() {
  const less = useLessMotion();
  return (
    <View style={styles().track}>
      <Animated.View style={[styles().bar, less ? null : { animationName: SWEEP, animationDuration: 1400, animationIterationCount: "infinite", animationTimingFunction: EASE_IN_OUT }]} />
    </View>
  );
}

export function Card(props: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles().card, { backgroundColor: t.surface, borderColor: t.line }, props.style]}>{props.children}</View>;
}

// On/off switch drawn in the app's own style (Android's Material switch
// looked foreign). Announced as a switch with its state.
export function Toggle(props: { value: boolean; label: string; onChange: (value: boolean) => void }) {
  const less = useLessMotion();
  const move = { transitionProperty: "transform", transitionDuration: less ? 0 : 180, transitionTimingFunction: EASE_OUT } as const;
  return (
    <AnimatedPressable
      accessibilityRole="switch"
      accessibilityLabel={props.label}
      accessibilityState={{ checked: props.value }}
      hitSlop={8}
      onPress={() => props.onChange(!props.value)}
      style={[styles().toggle, { backgroundColor: props.value ? t.primary : t.lineStrong, borderColor: props.value ? t.primaryRing : t.line }, TRACK_FADE]}
    >
      <Animated.View style={[styles().knob, { transform: [{ translateX: props.value ? 20 : 0 }] }, move]} />
    </AnimatedPressable>
  );
}
const TRACK_FADE: CSSTransitionProperties = { transitionProperty: ["backgroundColor", "borderColor"], transitionDuration: 180, transitionTimingFunction: EASE_OUT };

const styles = themed(() =>
  StyleSheet.create({
  button: { minHeight: 52, paddingVertical: 8, borderRadius: 14, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 16 },
  primary: { shadowColor: t.primary, shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  disabled: { opacity: 0.5 },
  iconButton: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: t.lineStrong, backgroundColor: t.fill, alignItems: "center", justifyContent: "center" },
  ping: { position: "absolute", borderWidth: 1.5, borderColor: "#2DD4BF" },
  chip: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 28, paddingLeft: 9, paddingRight: 11, borderRadius: 999, borderWidth: 1 },
  topBar: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 12 },
  card: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 14 },
  cameraCard: { paddingVertical: 16, borderRadius: 20 },
  kickerRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  track: { height: 6, borderRadius: 9, backgroundColor: "rgba(255,255,255,0.1)", overflow: "hidden", marginTop: 14, marginBottom: 10 },
  bar: { width: "35%", height: 6, borderRadius: 9, backgroundColor: t.point },
    toggle: { width: 52, height: 32, borderRadius: 999, borderWidth: 1, padding: 3, justifyContent: "center" },
    knob: { width: 24, height: 24, borderRadius: 999, backgroundColor: "#FFFFFF", shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
  }),
);
