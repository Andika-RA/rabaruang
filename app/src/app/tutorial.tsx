import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, { FadeInRight } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Rect, Text as SvgText } from "react-native-svg";
import { project, SAMPLE_GRAPH, type BoardElement, type Point } from "../lib/board";
import { playTone, restTone } from "../lib/sound";
import { setPrefs } from "../lib/use-prefs";
import { Button, Chip } from "../ui/components";
import { EASE_IN_OUT, easeOut, useLessMotion } from "../ui/motion";
import { FingerPoint, RabaCanvas } from "../ui/RabaCanvas";
import { RabaLayer, useScreenReader } from "./board";
import { font, t, themed, type } from "../ui/theme";

// Learning by touch takes longer than by sight (research: about 4x), so Raba
// opens with three short steps the first time. They teach by sound and touch:
// steps 1 and 3 are a practice box (the real Raba canvas on the sample graph),
// and step 2 plays the tones it describes.
// Each step slides in from the right, the way the steps move forward.
const NEXT = FadeInRight.duration(260).easing(easeOut);
const NEXT_TEXT = FadeInRight.duration(260).delay(40).easing(easeOut);

const STEPS = [
  { title: "Coba geser jari", body: "Letakkan satu jari di kotak latihan, lalu geser pelan. Di atas kurva terdengar nada dan terasa getar. Berhenti di titik untuk mendengar namanya." },
  { title: "Nada tinggi = kurva tinggi", body: "Makin tinggi kurva, makin tinggi nadanya. Di area kosong nada berhenti." },
  { title: "Lompat antarbagian", body: "Dengan TalkBack, sentuh kotak latihan, lalu geser ke kiri atau kanan untuk pindah: sumbu, kurva, lalu titik A, B, C." },
];

export default function Tutorial() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ next?: string }>();
  const window = useWindowDimensions();
  const [step, setStep] = useState(0);
  const [finger, setFinger] = useState<Point | null>(null);
  const [focus, setFocus] = useState<BoardElement | null>(null);
  const screenReader = useScreenReader();
  const [lit, setLit] = useState<number | null>(null);
  const sweep = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const intro = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const less = useLessMotion();
  const s = styles();
  const width = window.width - 32;
  const height = Math.round(width * 0.75);

  // Silences the practice box and the tone sample, and drops a pending intro.
  const stop = () => {
    clearTimeout(sweep.current);
    clearTimeout(intro.current);
    restTone();
  };
  const finish = () => {
    stop();
    setPrefs({ tutorialSeen: true });
    if (params.next === "raba") router.replace({ pathname: "/live", params: { mode: "raba" } });
    else router.back();
  };
  const announce = (n: number) => AccessibilityInfo.announceForAccessibility(`Langkah ${n + 1} dari 3. ${STEPS[n]!.title}. ${STEPS[n]!.body}`);
  const go = (next: number) => {
    stop();
    setLit(null);
    setFinger(null);
    setFocus(null);
    setStep(next);
    announce(next);
  };
  // Step 1 is announced once the screen has opened: said at once, TalkBack's
  // own reading of the new screen would cut it off.
  useEffect(() => {
    intro.current = setTimeout(() => announce(0), 500);
    return stop;
  }, []); // once, when the tutorial opens

  // The 13 tones of the picture, left to right, as a finger would hear them.
  const playSweep = () => {
    const play = (i: number) => {
      if (i === TONES.length) {
        restTone();
        return setLit(null);
      }
      setLit(i);
      playTone("curve", TONES[i]! / 170, i / (TONES.length - 1));
      sweep.current = setTimeout(() => play(i + 1), SWEEP_STEP_MS);
    };
    clearTimeout(sweep.current);
    play(0);
  };

  const view = useMemo(() => project(SAMPLE_GRAPH, width, height), [width, height]);
  const practice = step !== 1;
  return (
    <View style={[s.page, { paddingTop: insets.top + 6, paddingBottom: insets.bottom + 24 }]}>
      <View style={s.top}>
        <Button type="ghost" label="Lewati" onPress={finish} />
      </View>
      {/* Scrolls at large text sizes; the button below always stays on screen. */}
      <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ gap: 12 }}>
      <Animated.View key={`art${step}`} entering={NEXT} style={[s.art, { width, height }]} importantForAccessibility={practice ? "auto" : "no-hide-descendants"}>
        {practice ? (
          <>
            <RabaCanvas board={SAMPLE_GRAPH} view={view} width={width} height={height} ring={step === 2 ? focus : null} />
            <FingerPoint finger={finger} width={width} height={height} />
            <RabaLayer
              view={view}
              width={width}
              height={height}
              screenReader={!!screenReader}
              hostLabel="Kotak latihan. Geser satu jari untuk mencoba."
              onActive={() => {}}
              onFocused={setFocus}
              onFinger={setFinger}
            />
            <View style={s.hint} pointerEvents="none" importantForAccessibility="no-hide-descendants">
              <Chip kind="off" label="Kotak latihan" />
            </View>
          </>
        ) : (
          <Pitch width={width} height={height} lit={lit} />
        )}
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
        {/* The label stays put while the tones play: a changing label on the
            focused button would make TalkBack talk over them. A tap restarts. */}
        {step === 1 ? <Button type="secondary" icon="tone" label="Dengarkan contoh nada" onPress={playSweep} style={{ alignSelf: "flex-start" }} /> : null}
      </Animated.View>
      </ScrollView>
      <Button type="primary" label={step < 2 ? "Lanjut" : "Mulai"} trailing="arrow" onPress={() => (step < 2 ? go(step + 1) : finish())} />
    </View>
  );
}

// Thirteen tones as bars: low on the left, high in the middle where the curve
// peaks. While the sample plays, the bar sounding is lit.
const TONES = [30, 40, 60, 90, 130, 160, 170, 160, 130, 95, 70, 55, 50];
const SWEEP_STEP_MS = 160; // about 2 s for the whole curve

function Pitch({ width, height, lit }: { width: number; height: number; lit: number | null }) {
  const H = TONES;
  const on = lit ?? 6;
  const gap = width / 14;
  const scale = (height - 60) / 170;
  return (
    <Svg width={width} height={height}>
      {H.map((h, i) => (
        <Rect key={i} x={gap * (i + 0.6)} y={height - 40 - h * scale} width={gap * 0.6} height={h * scale} rx={gap * 0.3} fill={i === on ? t.point : t.graphCurve} fillOpacity={i === on ? 1 : 0.25 + h / 300} />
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
    hint: { position: "absolute", left: 12, top: 12 },
    dots: { flexDirection: "row", gap: 6, marginTop: 10 },
    dot: { width: 8, height: 8, borderRadius: 8, backgroundColor: t.lineStrong },
    dotOn: { width: 22, backgroundColor: t.point },
  }),
);
