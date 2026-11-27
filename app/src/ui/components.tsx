// Core components, matching the Figma "Design system" page. Sizes follow the
// research: 52 dp buttons, 44 dp icon buttons with a 48 dp hit area.

import { useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Icon, type IconName } from "./icons";
import { GLASS, t, themed, tokens, type } from "./theme";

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
}) {
  const c = BUTTON()[props.type];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: !!props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={({ pressed }) => [
        styles().button,
        { backgroundColor: c.bg, borderColor: c.ring },
        props.type === "primary" && styles().primary,
        pressed && styles().pressed,
        props.disabled && styles().disabled,
        props.style,
      ]}
    >
      {props.icon ? <Icon name={props.icon} color={c.text} /> : null}
      <Text style={[type.label, { color: c.text, textAlign: "center", flexShrink: 1 }]} numberOfLines={2}>
        {props.label}
      </Text>
      {props.trailing ? <Icon name={props.trailing} size={18} color={c.text} /> : null}
    </Pressable>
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
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      hitSlop={2}
      onPress={props.onPress}
      style={({ pressed }) => [styles().iconButton, props.onCamera && glass(solid), pressed && styles().pressed]}
    >
      <Icon name={props.icon} color={props.onCamera ? tokens.dark.text1 : t.text1} />
    </Pressable>
  );
}

// One ping every 2 s while something runs; still when the system asks for less motion.
function Pulse({ size = 10 }: { size?: number }) {
  const [ring] = useState(() => new Animated.Value(0));
  const [still, setStill] = useState(true);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => setStill(reduce));
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setStill);
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (still) return;
    const loop = Animated.loop(Animated.timing(ring, { toValue: 1, duration: 2000, easing: Easing.out(Easing.cubic), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [still, ring]);
  return (
    <View style={{ width: size, height: size }}>
      {still ? null : (
        <Animated.View
          style={[
            styles().ping,
            { width: size, height: size, borderRadius: size },
            { opacity: ring.interpolate({ inputRange: [0, 0.8, 1], outputRange: [0.7, 0, 0] }), transform: [{ scale: ring.interpolate({ inputRange: [0, 0.8, 1], outputRange: [1, 2.6, 2.6] }) }] },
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
    <View
      accessible
      accessibilityLabel={props.label}
      style={[styles().chip, { backgroundColor: c.bg, borderColor: c.ring }, props.kind === "neutral" && glass(solid)]}
    >
      {props.icon ? (
        <Icon name={props.icon} size={15} color={CHIP_ICON()[props.kind] ?? c.text} />
      ) : props.kind === "tealPulse" ? (
        <Pulse />
      ) : (
        <Point grey={props.kind === "off"} />
      )}
      <Text style={[type.chip, { color: c.text }]} numberOfLines={1}>
        {props.label}
      </Text>
    </View>
  );
}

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

// Indeterminate bar: reading reports no progress, so none is faked.
function Busy() {
  const [x] = useState(() => new Animated.Value(0.3));
  const [width, setWidth] = useState(0);
  useEffect(() => {
    // Static (a still bar) when the system asks for less motion.
    let loop: Animated.CompositeAnimation | null = null;
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled || reduce) return;
      x.setValue(0); // slide in from the left, not from the still position
      loop = Animated.loop(Animated.timing(x, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
      loop.start();
    });
    return () => {
      cancelled = true;
      loop?.stop();
    };
  }, [x]);
  return (
    <View style={styles().track} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Animated.View style={[styles().bar, { width: width * 0.35, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-width * 0.35, width] }) }] }]} />
    </View>
  );
}

export function Card(props: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles().card, { backgroundColor: t.surface, borderColor: t.line }, props.style]}>{props.children}</View>;
}

// On/off switch drawn in the app's own style (Android's Material switch
// looked foreign). Announced as a switch with its state.
export function Toggle(props: { value: boolean; label: string; onChange: (value: boolean) => void }) {
  const [x] = useState(() => new Animated.Value(props.value ? 1 : 0));
  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled) return;
      if (reduce) x.setValue(props.value ? 1 : 0);
      else Animated.timing(x, { toValue: props.value ? 1 : 0, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    });
    return () => {
      cancelled = true;
    };
  }, [props.value, x]);
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={props.label}
      accessibilityState={{ checked: props.value }}
      hitSlop={8}
      onPress={() => props.onChange(!props.value)}
      style={[styles().toggle, { backgroundColor: props.value ? t.primary : t.lineStrong, borderColor: props.value ? t.primaryRing : t.line }]}
    >
      <Animated.View style={[styles().knob, { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, 20] }) }] }]} />
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
  button: { minHeight: 52, paddingVertical: 8, borderRadius: 14, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 16 },
  primary: { shadowColor: t.primary, shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  pressed: { transform: [{ scale: 0.97 }] },
  disabled: { opacity: 0.5 },
  iconButton: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: t.lineStrong, backgroundColor: t.fill, alignItems: "center", justifyContent: "center" },
  ping: { position: "absolute", borderWidth: 1.5, borderColor: "#2DD4BF" },
  chip: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 28, paddingLeft: 9, paddingRight: 11, borderRadius: 999, borderWidth: 1 },
  topBar: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 12 },
  card: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 14 },
  cameraCard: { paddingVertical: 16, borderRadius: 20 },
  kickerRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  track: { height: 6, borderRadius: 9, backgroundColor: "rgba(255,255,255,0.1)", overflow: "hidden", marginTop: 14, marginBottom: 10 },
  bar: { height: 6, borderRadius: 9, backgroundColor: t.point },
    toggle: { width: 52, height: 32, borderRadius: 999, borderWidth: 1, padding: 3, justifyContent: "center" },
    knob: { width: 24, height: 24, borderRadius: 999, backgroundColor: "#FFFFFF", shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
  }),
);
