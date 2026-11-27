import { Pressable, StyleSheet, Text } from "react-native";

export const colors = { ink: "#0f172a", muted: "#475569", line: "#cbd5e1", accent: "#1d4ed8", danger: "#b91c1c", page: "#ffffff" };

export function Button(props: { label: string; onPress: () => void; disabled?: boolean; quiet?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={({ pressed }) => [styles.button, props.quiet && styles.quiet, (pressed || props.disabled) && styles.dim]}
    >
      <Text style={[styles.label, props.quiet && styles.quietLabel]}>{props.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 56, borderRadius: 12, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  quiet: { backgroundColor: "transparent", borderWidth: 2, borderColor: colors.accent },
  dim: { opacity: 0.5 },
  label: { color: "#fff", fontSize: 18, fontWeight: "700" },
  quietLabel: { color: colors.accent },
});
