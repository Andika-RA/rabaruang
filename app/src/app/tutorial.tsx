import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { AccessibilityInfo, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, { FadeInRight } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Rect, Text as SvgText } from "react-native-svg";
import { project, SAMPLE_GRAPH } from "../lib/board";
import { setPrefs } from "../lib/use-prefs";
import { Button } from "../ui/components";
import { EASE_IN_OUT, easeOut, useLessMotion } from "../ui/motion";
import { RabaCanvas } from "../ui/RabaCanvas";
import { font, t, themed, type } from "../ui/theme";

// Learning by touch takes longer than by sight (research: about 4x), so Raba
// opens with three short steps the first time.
// Each step slides in from the right, the way the steps move forward.
const NEXT = FadeInRight.duration(260).easing(easeOut);
const NEXT_TEXT = FadeInRight.duration(260).delay(40).easing(easeOut);

const STEPS = [
  { title: "Geser jari di atas gambar", body: "Jari di atas kurva terasa bergetar, dan label diucapkan saat jari berhenti." },
  { title: "Nada tinggi = kurva tinggi", body: "Makin tinggi kurva di bawah jari, makin tinggi nadanya. Di area kosong nada berhenti." },
  { title: "Lompat antarbagian", body: "Dengan TalkBack, geser ke kiri atau kanan untuk pindah dari sumbu ke kurva, lalu ke titik berlabel." },
];

export default function Tutorial() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ next?: string }>();
  const window = useWindowDimensions();
  const [step, setStep] = useState(0);
  const less = useLessMotion();
  const s = styles();
  const width = window.width - 32;
  const height = Math.round(width * 0.75);

  const finish = () => {
    setPrefs({ tutorialSeen: true });
    if (params.next === "raba") router.replace({ pathname: "/live", params: { mode: "raba" } });
    else router.back();
  };
  const go = (next: number) => {
    setStep(next);
    AccessibilityInfo.announceForAccessibility(`Langkah ${next + 1} dari 3. ${STEPS[next]!.title}. ${STEPS[next]!.body}`);
  };

  const view = useMemo(() => project(SAMPLE_GRAPH, width, height), [width, height]);
  const b = view.marks.find((m) => m.source.id === "b")!;
  return (
    <View style={[s.page, { paddingTop: insets.top + 6, paddingBottom: insets.bottom + 24 }]}>
      <View style={s.top}>
        <Button type="ghost" label="Lewati" onPress={finish} />
      </View>
      {/* Scrolls at large text sizes; the button below always stays on screen. */}
      <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ gap: 12 }}>
      <Animated.View key={`art${step}`} entering={NEXT} style={[s.art, { width, height }]} accessible={false} importantForAccessibility="no-hide-descendants">
        {step === 1 ? <Pitch width={width} height={height} /> : <RabaCanvas board={SAMPLE_GRAPH} view={view} width={width} height={height} finger={step === 0 ? { x: b.x, y: b.y } : null} ring={step === 2 ? b.source : null} />}
      </Animated.View>
      <View style={s.dots}>
        {STEPS.map((_, i) => (
          <Animated.View key={i} style={[s.dot, i === step && s.dotOn, { transitionProperty: ["width", "backgroundColor"], transitionDuration: less ? 0 : 250, transitionTimingFunction: EASE_IN_OUT }]} />
        ))}
      </View>
      <Animated.View key={`text${step}`} entering={NEXT_TEXT} style={{ gap: 12 }}>
        <Text style={[type.heading, { color: t.text1 }]} accessibilityRole="header">
          {STEPS[step]!.title}
        </Text>
        <Text style={[type.lead, { color: t.text2 }]}>{STEPS[step]!.body}</Text>
      </Animated.View>
      </ScrollView>
      <Button type="primary" label={step < 2 ? "Lanjut" : "Mulai"} trailing="arrow" onPress={() => (step < 2 ? go(step + 1) : finish())} />
    </View>
  );
}

// Thirteen tones as bars: low on the left, high in the middle where the curve peaks.
function Pitch({ width, height }: { width: number; height: number }) {
  const H = [30, 40, 60, 90, 130, 160, 170, 160, 130, 95, 70, 55, 50];
  const gap = width / 14;
  const scale = (height - 60) / 170;
  return (
    <Svg width={width} height={height}>
      {H.map((h, i) => (
        <Rect key={i} x={gap * (i + 0.6)} y={height - 40 - h * scale} width={gap * 0.6} height={h * scale} rx={gap * 0.3} fill={i === 6 ? t.point : t.graphCurve} fillOpacity={i === 6 ? 1 : 0.25 + h / 300} />
      ))}
      <SvgText x={gap * 0.6} y={height - 14} fill={t.text4} fontSize={13} fontFamily={font.ui}>
        nada rendah
      </SvgText>
      <SvgText x={width - gap * 0.6} y={height - 14} fill={t.text4} fontSize={13} fontFamily={font.ui} textAnchor="end">
        nada tinggi
      </SvgText>
    </Svg>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    page: { flex: 1, gap: 12, paddingHorizontal: 16, backgroundColor: t.bg },
    top: { flexDirection: "row", justifyContent: "flex-end" },
    art: { borderRadius: 16, overflow: "hidden", backgroundColor: t.recess, borderWidth: 1, borderColor: t.line },
    dots: { flexDirection: "row", gap: 6, marginTop: 10 },
    dot: { width: 8, height: 8, borderRadius: 8, backgroundColor: t.lineStrong },
    dotOn: { width: 22, backgroundColor: t.point },
  }),
);
