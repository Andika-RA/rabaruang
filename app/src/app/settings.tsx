import Constants from "expo-constants";
import { router } from "expo-router";
import { useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Prefs } from "../lib/prefs";
import { setPrefs, usePrefs } from "../lib/use-prefs";
import { Press, Toggle as Switch, TopBar } from "../ui/components";
import { Icon, type IconName } from "../ui/icons";
import { EASE_IN_OUT, useLessMotion } from "../ui/motion";
import { t, themed, type } from "../ui/theme";

export default function Settings() {
  const insets = useSafeAreaInsets();
  const prefs = usePrefs();
  const s = styles();
  return (
    <View style={[s.page, { paddingTop: insets.top }]}>
      <TopBar title="Pengaturan" onBack={() => router.back()} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 24 }]}>
        <Section title="Tampilan">
          <Segmented
            label="Tema"
            value={prefs.theme}
            options={[
              ["system", "Sistem"],
              ["dark", "Gelap"],
              ["light", "Terang"],
            ]}
            onChange={(theme) => setPrefs({ theme })}
          />
        </Section>

        <Section title="Takarir">
          <View style={s.box}>
            <View style={s.between}>
              <Text style={[type.label, { color: t.text1 }]}>Ukuran teks</Text>
              <Text style={[type.label, { color: t.text3 }]}>{prefs.captionSize}</Text>
            </View>
            <View style={s.stepper}>
              <Step sign="−" label="Perkecil teks takarir" onPress={() => setPrefs({ captionSize: Math.max(20, prefs.captionSize - 4) })} />
              <Text style={[type.caption, { color: t.text2, fontSize: prefs.captionSize, lineHeight: prefs.captionSize * 1.35, flex: 1, textAlign: "center" }]} numberOfLines={2}>
                titik B
              </Text>
              <Step sign="+" label="Perbesar teks takarir" onPress={() => setPrefs({ captionSize: Math.min(48, prefs.captionSize + 4) })} />
            </View>
          </View>
        </Section>

        <Section title="Raba">
          <View style={s.list}>
            <Toggle icon="tone" label="Nada mengikuti kurva" value={prefs.tone} onChange={(tone) => setPrefs({ tone })} />
            <Toggle icon="vibrate" label="Getar" value={prefs.vibrate} onChange={(vibrate) => setPrefs({ vibrate })} />
            <Toggle icon="summary" label="Ringkasan otomatis" value={prefs.autoSummary} onChange={(autoSummary) => setPrefs({ autoSummary })} last />
          </View>
          <Row icon="raba" label="Ulangi tutorial Raba" onPress={() => router.push("/tutorial")} />
        </Section>

        <Section title="Mode awal">
          <Segmented
            label="Mode saat aplikasi dibuka"
            value={prefs.mode ?? "ask"}
            options={[
              ["ask", "Tanya"],
              ["raba", "Raba"],
              ["sorot", "Sorot"],
            ]}
            onChange={(mode) => setPrefs({ mode: mode as Prefs["mode"] })}
          />
        </Section>

        {/* For testers: a long press opens the developer menu. */}
        <Pressable onLongPress={() => router.push("/dev")} accessibilityHint="Tekan lama untuk menu developer" style={s.version}>
          <Text style={[type.small, { color: t.text3 }]}>{`RabaRuang ${Constants.expoConfig?.version ?? ""}`}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <Text style={[type.kicker, { color: t.text3, paddingHorizontal: 4 }]} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  const s = styles();
  const less = useLessMotion();
  // The light pill slides to the picked option (equal widths, so one measure).
  const [inner, setInner] = useState(0);
  const width = inner / options.length;
  const index = Math.max(0, options.findIndex(([v]) => v === value));
  return (
    <View style={s.segmented} accessibilityRole="radiogroup" accessibilityLabel={label} onLayout={(e) => setInner(e.nativeEvent.layout.width - 8)}>
      {inner ? (
        <Animated.View
          pointerEvents="none"
          style={[s.pill, { width, transform: [{ translateX: index * width }], transitionProperty: "transform", transitionDuration: less ? 0 : 250, transitionTimingFunction: EASE_IN_OUT }]}
        />
      ) : null}
      {options.map(([v, text]) => {
        const on = v === value;
        return (
          <Pressable key={v} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onChange(v)} style={[s.segment, on && !inner && s.segmentOn]}>
            <Text style={[type.label, { fontSize: 14, color: on ? t.text1 : t.text3 }]}>{text}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Toggle(props: { icon: IconName; label: string; value: boolean; onChange: (v: boolean) => void; last?: boolean }) {
  const s = styles();
  return (
    <View style={[s.row, !props.last && s.divider]}>
      <Icon name={props.icon} color={t.text1} />
      <Text style={[type.label, { color: t.text1, flex: 1, fontSize: 15 }]}>{props.label}</Text>
      <Switch value={props.value} onChange={props.onChange} label={props.label} />
    </View>
  );
}

function Row(props: { icon: IconName; label: string; onPress: () => void }) {
  const s = styles();
  return (
    <Press accessibilityRole="button" onPress={props.onPress} style={[s.list, s.row]}>
      <Icon name={props.icon} color={t.text1} />
      <Text style={[type.label, { color: t.text1, flex: 1, fontSize: 15 }]}>{props.label}</Text>
      <Icon name="chevron" color={t.text4} />
    </Press>
  );
}

function Step({ sign, label, onPress }: { sign: string; label: string; onPress: () => void }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles().step}>
      <Text style={[type.title, { color: t.text1, fontSize: 24 }]}>{sign}</Text>
    </Press>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    page: { flex: 1, backgroundColor: t.bg },
    content: { gap: 22, paddingHorizontal: 16, paddingTop: 8 },
    box: { gap: 12, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface },
    between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    stepper: { flexDirection: "row", alignItems: "center", gap: 12 },
    step: { width: 48, height: 48, borderRadius: 12, borderWidth: 1, borderColor: t.lineStrong, backgroundColor: t.fill, alignItems: "center", justifyContent: "center" },
    list: { borderRadius: 16, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, overflow: "hidden" },
    row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 16 },
    divider: { borderBottomWidth: 1, borderBottomColor: t.line },
    segmented: { flexDirection: "row", padding: 3, borderRadius: 12, borderWidth: 1, borderColor: t.line, backgroundColor: t.fill },
    segment: { flex: 1, minHeight: 44, borderRadius: 9, alignItems: "center", justifyContent: "center" },
    segmentOn: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.lineStrong },
    pill: { position: "absolute", left: 3, top: 3, bottom: 3, borderRadius: 9, backgroundColor: t.surface, borderWidth: 1, borderColor: t.lineStrong },
    version: { alignItems: "center", paddingVertical: 12 },
  }),
);
