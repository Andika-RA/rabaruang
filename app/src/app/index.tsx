import { useLinkingURL } from "expo-linking";
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { cancelAnimation, interpolateColor, useAnimatedProps, useSharedValue, withRepeat, withSequence, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path, Rect, Text as SvgText } from "react-native-svg";
import { SAMPLE_GRAPH } from "../lib/board";
import { checkOffline, downloadIndonesian, type Offline } from "../lib/captions";
import { EMULATOR, ocrBlocked, useOcr } from "../lib/ocr";
import { pickAndRead, photoSource } from "../lib/photo-input";
import { photoFromParams } from "../lib/photo-link";
import { readPhoto } from "../lib/read-board";
import { findIndonesianVoice } from "../lib/sound";
import { setReading } from "../lib/store";
import { getPrefs, setPrefs } from "../lib/use-prefs";
import { useVlm } from "../lib/vlm-provider";
import { Button, Card, IconButton, Press } from "../ui/components";
import { Icon, Logo } from "../ui/icons";
import { appear, appearAt, EASE_OUT, easeInOut, enter, reflow, sink, useLessMotion } from "../ui/motion";
import { font, t, type, themed } from "../ui/theme";

let openedOnLaunch = false; // the remembered mode opens once per app start
let openedPhoto: string | null = null; // a test photo is read once per app start

export default function Home() {
  const insets = useSafeAreaInsets();
  const less = useLessMotion();
  const ocr = useOcr();
  const vlm = useVlm();
  const [offline, setOffline] = useState<Offline | null>(null);
  const [voice, setVoice] = useState<boolean | null>(null);
  const [setupNote, setSetupNote] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  // null until the student taps it: open by itself while OCR or VLM models are
  // still downloading upfront, so setup progress is immediately visible.
  const [open, setOpen] = useState<boolean | null>(null);
  // On an emulator the reader is off unless a test link asks for it (?ocr=1).
  const url = useLinkingURL();
  const blocked = ocrBlocked(url);
  const shown = open ?? (!ocr.isReady || (!blocked && !vlm.isReady));

  const refresh = useCallback(() => {
    checkOffline().then(setOffline);
    findIndonesianVoice().then(setVoice, () => setVoice(false));
  }, []);
  useEffect(refresh, [refresh]);

  // A test photo opened by link, so an automated run never opens the tester's
  // gallery (rabaruang://?photo=file:///…&width=899&height=1599&ocr=1).
  const { photo: photoParam, width: widthParam, height: heightParam } = useLocalSearchParams<{ photo?: string; width?: string; height?: string }>();
  const photo = useMemo(() => photoFromParams({ photo: photoParam, width: widthParam, height: heightParam }), [photoParam, widthParam, heightParam]);
  const ready = ocr.isReady;
  useEffect(() => {
    const recognize = ocr.recognizeCharacters;
    if (!ready || !photo || !recognize || openedPhoto === photo.uri) return;
    openedPhoto = photo.uri; // a remounted home (a theme change, say) must not read it twice
    (async () => {
      try {
        const source = await photoSource(photo.uri, photo.width, photo.height);
        const reading = await readPhoto(source, recognize);
        setReading(reading);
        router.push("/board");
      } catch {
        setNote("Foto dari tautan tidak bisa dibaca.");
      }
    })();
  }, [ready, photo, ocr.recognizeCharacters]);

  const items = [
    {
      ok: ocr.isReady,
      title: "Model baca tulisan",
      detail: blocked
        ? "Tidak dimuat di emulator. Buka tautan uji dengan ?ocr=1 untuk memuatnya."
        : ocr.error
          ? `Gagal dimuat: ${String(ocr.error)}`
          : ocr.isReady
            ? "24 MB · Siap"
            : ocr.downloadProgress >= 100
              ? "Memuat model…"
              : `Mengunduh ${Math.floor(ocr.downloadProgress)}% · sekali saja, butuh internet`,
    },
    {
      ok: EMULATOR || vlm.isReady,
      title: "Model visi STEM (LFM 2.5 VL)",
      detail: EMULATOR
        ? "Tidak dimuat di emulator"
        : vlm.error
          ? `Gagal dimuat: ${String(vlm.error)}`
          : vlm.isReady
            ? "Siap · verifikasi & analisis otomatis saat Raba"
            : vlm.downloadProgress >= 100
              ? "Menyiapkan model…"
              : `Mengunduh ${Math.floor(vlm.downloadProgress)}% · sekali saja, butuh internet`,
      action: vlm.error ? ("retry-vlm" as const) : undefined,
    },
    {
      ok: offline?.state === "ready",
      title: "Takarir offline (Sorot)",
      detail:
        offline === null
          ? "Memeriksa…"
          : offline.state === "ready"
            ? "Siap"
            : offline.state === "missing"
              ? "Bahasa Indonesia offline belum terpasang."
              : offline.reason,
      action: offline?.state === "missing" ? ("download" as const) : undefined,
    },
    {
      ok: voice === true,
      title: "Suara bahasa Indonesia",
      detail:
        voice === null
          ? "Memeriksa…"
          : voice
            ? "Siap"
            : "Belum terpasang. Buka Pengaturan › Text-to-speech › Mesin Google › Instal data suara › Indonesia.",
    },
  ] as const;
  const done = items.filter((i) => i.ok).length;

  // The pick is remembered and opened straight away next launch (settings can
  // switch that off). Raba starts with the tutorial the first time.
  const start = (mode: "raba" | "sorot") => {
    openedOnLaunch = true; // a remounted home must not open the camera again
    if (getPrefs().mode !== "ask") setPrefs({ mode });
    if (mode === "raba" && !getPrefs().tutorialSeen) router.push({ pathname: "/tutorial", params: { next: "raba" } });
    else router.push({ pathname: "/live", params: { mode } });
  };
  // A gallery photo is read exactly like a camera frame. The ref behind busy is
  // set before the first await, so a second tap cannot start a second read.
  const choosePhoto = async () => {
    if (busyRef.current) return;
    const recognize = ocr.recognizeCharacters;
    if (!ocr.isReady || !recognize) {
      setNote("Model baca tulisan belum siap. Tunggu sebentar, lalu coba lagi.");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setNote("");
    try {
      const picked = await pickAndRead(recognize);
      if (picked.kind === "cancelled") return;
      if (picked.kind === "failed") {
        setNote(picked.message);
        return;
      }
      setReading(picked.reading);
      router.push("/board");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  // Only the first time the model is ready after launch: a home remounted later
  // (a theme change remounts every screen) must not open the camera.
  // Not over another screen: if the student already went elsewhere while the
  // model loaded, home stays put. Raba still opens with the tutorial once.
  const navigation = useNavigation();
  useEffect(() => {
    if (photo) {
      openedOnLaunch = true; // a test photo replaces the remembered camera
      return;
    }
    if (!ready || openedOnLaunch) return;
    openedOnLaunch = true;
    const mode = getPrefs().mode;
    if (!navigation.isFocused() || (mode !== "raba" && mode !== "sorot")) return;
    if (mode === "raba" && !getPrefs().tutorialSeen) router.push({ pathname: "/tutorial", params: { next: "raba" } });
    else router.push({ pathname: "/live", params: { mode } });
  }, [ready, navigation, photo]);

  return (
    <ScrollView showsVerticalScrollIndicator={false} style={{ backgroundColor: t.bg }} contentContainerStyle={[styles().page, { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 24 }]}>
      {/* The page settles in from the top, one block after another. */}
      <Animated.View entering={enter(0)} style={styles().header}>
        <Logo size={38} on={t.bg === "#0F172A" ? "dark" : "light"} />
        <Text style={[type.title, { color: t.text1, flex: 1 }]} accessibilityRole="header" accessibilityLabel="RabaRuang">
          Raba<Text style={{ color: t.primaryText }}>Ruang</Text>
        </Text>
        <IconButton icon="settings" label="Pengaturan" onPress={() => router.push("/settings")} />
      </Animated.View>

      <Animated.View entering={enter(1)} style={{ gap: 6, paddingHorizontal: 4 }}>
        <Text style={[type.heading, { color: t.text1 }]} accessibilityRole="header">
          Pilih cara belajar
        </Text>
        <Text style={[type.lead, { color: t.text3 }]}>Semua diproses di ponsel, tanpa internet.</Text>
      </Animated.View>

      {done < items.length ? (
        <Animated.View entering={enter(2)} exiting={sink} layout={reflow}>
        <Card style={{ borderColor: t.warnRing, backgroundColor: t.warnBg, gap: 12 }}>
          <Press accessibilityRole="button" accessibilityState={{ expanded: shown }} onPress={() => setOpen(!shown)} style={styles().bannerHead}>
            <Icon name="download" color={t.warnText} />
            <Text style={[type.label, { color: t.text1, flex: 1 }]}>{`Siapkan offline · ${done} dari ${items.length}`}</Text>
            <Animated.View style={{ transform: [{ rotate: shown ? "90deg" : "0deg" }], transitionProperty: "transform", transitionDuration: less ? 0 : 200, transitionTimingFunction: EASE_OUT }}>
              <Icon name="chevron" color={t.text3} />
            </Animated.View>
          </Press>
          {shown
            ? items.map((item, i) => (
                <Animated.View key={item.title} entering={appearAt(i * 40)} style={styles().setupRow}>
                  <Icon name={item.ok ? "ready" : "warning"} color={item.ok ? t.pointText : t.warnText} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[type.label, { color: t.text1, fontSize: 15 }]}>{item.title}</Text>
                    <Text style={[type.small, { color: t.text3 }]}>{item.detail}</Text>
                    {"action" in item && item.action === "download" ? (
                      <Button type="secondary" label="Unduh bahasa Indonesia" icon="download" onPress={async () => setSetupNote(await downloadIndonesian())} style={{ marginTop: 8 }} />
                    ) : "action" in item && item.action === "retry-vlm" ? (
                      <Button type="secondary" label="Coba unduh lagi" icon="download" onPress={vlm.retry} style={{ marginTop: 8 }} />
                    ) : null}
                  </View>
                </Animated.View>
              ))
            : null}
          {shown ? <Button type="ghost" label="Periksa lagi" onPress={refresh} /> : null}
          {setupNote ? <Text style={[type.small, { color: t.text2 }]}>{setupNote}</Text> : null}
        </Card>
        </Animated.View>
      ) : null}

      <Animated.View entering={enter(3)} layout={reflow}>
      <Card style={{ gap: 14, borderRadius: 20 }}>
        <View style={{ gap: 4 }}>
          <View style={styles().titleRow}>
            <Text style={[type.display, { color: t.text1 }]}>Raba</Text>
            <Text style={[type.kicker, { color: t.text3, fontSize: 11 }]}>Mode utama</Text>
          </View>
          <Text style={[type.lead, { color: t.text2 }]}>Jelajahi grafik di papan dengan sentuhan, suara, dan getar.</Text>
        </View>
        <Preview />
        <Button type="primary" label="Mulai Raba" trailing="arrow" disabled={!ocr.isReady || busy} onPress={() => start("raba")} />
      </Card>
      </Animated.View>

      <Animated.View entering={enter(4)} layout={reflow}>
      <Press
        accessibilityRole="button"
        accessibilityLabel="Sorot. Takarir dan penanda di papan."
        accessibilityState={{ disabled: !ocr.isReady || busy }}
        disabled={!ocr.isReady || busy}
        onPress={() => start("sorot")}
        style={[styles().modeRow, (!ocr.isReady || busy) && { opacity: 0.5 }]}
      >
        <View style={styles().iconBox}>
          <Icon name="sorot" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[type.label, { color: t.text1, fontSize: 17, fontWeight: "700" }]}>Sorot</Text>
          <Text style={[type.small, { color: t.text3 }]}>Takarir + penanda di papan</Text>
        </View>
        <Icon name="arrow" color={t.text4} />
      </Press>
      </Animated.View>

      <Animated.View entering={enter(5)} layout={reflow}>
      <Press
        accessibilityRole="button"
        accessibilityLabel={busy ? "Membaca foto…" : "Pilih foto. Baca papan dari foto di galeri."}
        accessibilityState={{ disabled: !ocr.isReady || busy, busy }}
        disabled={!ocr.isReady || busy}
        onPress={choosePhoto}
        style={[styles().modeRow, (!ocr.isReady || busy) && { opacity: 0.5 }]}
      >
        <View style={styles().iconBox}>
          <Icon name="image" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[type.label, { color: t.text1, fontSize: 17, fontWeight: "700" }]}>{busy ? "Membaca foto…" : "Pilih foto"}</Text>
          <Text style={[type.small, { color: t.text3 }]}>
            {busy ? "Tunggu sebentar, papan sedang dibaca." : ocr.isReady ? "Baca papan dari foto di galeri" : "Tunggu model baca tulisan siap."}
          </Text>
        </View>
        {busy ? <ActivityIndicator size="small" color={t.pointText} /> : <Icon name="arrow" color={t.text4} />}
      </Press>
      {note ? (
        <Text style={[type.small, { color: t.dangerText, paddingHorizontal: 4, paddingTop: 8 }]} accessibilityLiveRegion="polite">
          {note}
        </Text>
      ) : null}
      </Animated.View>

      {done === items.length ? (
        <Animated.View entering={appear} layout={reflow} style={styles().ready}>
          <Icon name="ready" size={18} color={t.pointText} />
          <Text style={[type.chip, { color: t.text3 }]}>Siap dipakai offline</Text>
        </Animated.View>
      ) : null}

      <Animated.View entering={enter(6)} layout={reflow}>
      <Button
        type="ghost"
        label="Coba dengan contoh grafik"
        disabled={busy}
        onPress={() => {
          setReading({ board: SAMPLE_GRAPH, photo: null, texts: [], timings: [] });
          router.push("/board");
        }}
      />
      </Animated.View>
    </ScrollView>
  );
}

// The Raba card previews the real canvas: blue curve, teal finger point, label
// B. The point slides along the curve and B lights up as it passes, showing
// what Raba does. It rests while home is hidden, and stays put with less motion.
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedRect = Animated.createAnimatedComponent(Rect);
const START = 0.3; // where the point rests: left of the peak, as in the design

// A point on the preview curve, 0 to 1 (two cubic segments joined at the peak).
function onCurve(u: number) {
  "worklet";
  const [a, b, c, d, s] = u < 0.5 ? [[0, 128], [70, 124], [105, 34], [150, 34], u * 2] as const : [[150, 34], [195, 34], [232, 118], [296, 120], u * 2 - 1] as const;
  const m = 1 - s;
  const k = [m * m * m, 3 * m * m * s, 3 * m * s * s, s * s * s];
  return { x: k[0]! * a[0] + k[1]! * b[0] + k[2]! * c[0] + k[3]! * d[0], y: k[0]! * a[1] + k[1]! * b[1] + k[2]! * c[1] + k[3]! * d[1] };
}

function Preview() {
  const curve = "M0 128 C70 124 105 34 150 34 S232 118 296 120";
  const less = useLessMotion();
  const along = useSharedValue(START);
  useFocusEffect(
    useCallback(() => {
      if (less) return;
      const glide = { duration: 2400, easing: easeInOut };
      along.set(withRepeat(withSequence(withTiming(0.86, glide), withTiming(0.86, { duration: 600 }), withTiming(0.14, glide), withTiming(0.14, { duration: 600 })), -1));
      return () => cancelAnimation(along);
    }, [less, along]),
  );
  const ring = t.labelRing;
  const lit = t.point;
  // One set of props per circle: an animated props object drives one component.
  const at = () => {
    "worklet";
    const p = onCurve(along.get());
    return { cx: p.x, cy: p.y };
  };
  const halo = useAnimatedProps(at);
  const edge = useAnimatedProps(at);
  const dot = useAnimatedProps(at);
  const label = useAnimatedProps(() => ({ stroke: interpolateColor(Math.abs(onCurve(along.get()).x - 150), [8, 30], [lit, ring]) }));
  // The viewBox leaves room above the label, so a wide card never crops it.
  return (
    <View style={styles().preview} accessible={false} importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" viewBox="0 -14 296 164" preserveAspectRatio="xMidYMid slice">
        <Path d={curve} stroke={t.graphGlow} strokeWidth={12} strokeLinecap="round" fill="none" />
        <Path d={curve} stroke={t.graphCurve} strokeWidth={4} strokeLinecap="round" fill="none" />
        <AnimatedCircle r={23} fill={t.point} fillOpacity={0.08} animatedProps={halo} />
        <AnimatedCircle r={15.4} stroke={t.point} strokeOpacity={0.45} strokeWidth={1.5} fill="none" animatedProps={edge} />
        <AnimatedCircle r={7} fill={t.point} stroke="#FFFFFF" strokeWidth={3} animatedProps={dot} />
        <AnimatedRect x={137} y={6} width={26} height={20} rx={6} fill={t.labelBg} stroke={ring} strokeWidth={1.5} animatedProps={label} />
        <SvgText x={150} y={20.5} fill={t.text1} fontSize={12} fontWeight="700" fontFamily={font.read} textAnchor="middle">
          B
        </SvgText>
      </Svg>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    page: { gap: 14, paddingHorizontal: 16 },
    header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 4, paddingBottom: 12 },
    titleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
    bannerHead: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
    setupRow: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
    preview: { height: 150, borderRadius: 14, overflow: "hidden", backgroundColor: t.recess, borderWidth: 1, borderColor: t.line },
    modeRow: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 76, paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface },
    iconBox: { width: 44, height: 44, borderRadius: 12, backgroundColor: t.fill, alignItems: "center", justifyContent: "center" },
    ready: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 },
  }),
);
