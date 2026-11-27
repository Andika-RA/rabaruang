import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path, Rect, Text as SvgText } from "react-native-svg";
import { models, useOpticalCharacterRecognizer } from "react-native-executorch";
import { SAMPLE_GRAPH } from "../lib/board";
import { checkOffline, downloadIndonesian, type Offline } from "../lib/captions";
import { readPhoto } from "../lib/read-board";
import { findIndonesianVoice } from "../lib/sound";
import { setReading, setRecognizer } from "../lib/store";
import { getPrefs, setPrefs } from "../lib/use-prefs";
import { Button, Card, IconButton } from "../ui/components";
import { Icon, Logo } from "../ui/icons";
import { font, t, type, themed } from "../ui/theme";

// The Mac's Android emulator crashes loading the text model (it advertises SME2
// instructions the host cannot run), so the model is skipped there and only the
// UI is testable. Real phones never match this.
const EMULATOR = Platform.OS === "android" && /sdk_gphone|emu64|generic/i.test(String((Platform.constants as { Fingerprint?: string }).Fingerprint ?? ""));

let openedOnLaunch = false; // the remembered mode opens once per app start

export default function Home() {
  const insets = useSafeAreaInsets();
  // About 24 MB, downloaded once, then cached on the phone for offline use.
  const ocr = useOpticalCharacterRecognizer(models.ocr.PADDLE.PPOCRV6_SMALL.XNNPACK, { preventLoad: EMULATOR });
  const [offline, setOffline] = useState<Offline | null>(null);
  const [voice, setVoice] = useState<boolean | null>(null);
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => setRecognizer(ocr.recognizeCharacters ?? null), [ocr.recognizeCharacters]);

  const refresh = useCallback(() => {
    checkOffline().then(setOffline);
    findIndonesianVoice().then(setVoice, () => setVoice(false));
  }, []);
  useEffect(refresh, [refresh]);

  // Development only: a test photo opened by link, so a test run never opens
  // the tester's gallery (rabaruang://?photo=file:///…&width=899&height=1599).
  const test = useLocalSearchParams<{ photo?: string; width?: string; height?: string }>();
  const ready = ocr.isReady;
  useEffect(() => {
    const recognize = ocr.recognizeCharacters;
    if (!__DEV__ || !ready || !test.photo || !recognize) return;
    readPhoto({ uri: test.photo, width: Number(test.width), height: Number(test.height) }, recognize).then((reading) => {
      setReading(reading);
      router.push("/board");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per link, when the reader is ready
  }, [ready, test.photo]);

  const items = [
    { ok: ocr.isReady, title: "Model baca tulisan", detail: EMULATOR ? "Tidak dimuat di emulator" : ocr.error ? `Gagal dimuat: ${String(ocr.error)}` : ocr.isReady ? "24 MB · Siap" : `Mengunduh ${Math.round(ocr.downloadProgress)}% · sekali saja, butuh internet` },
    { ok: offline?.state === "ready", title: "Takarir offline (Sorot)", detail: offline === null ? "Memeriksa…" : offline.state === "ready" ? "Siap" : offline.state === "missing" ? "Bahasa Indonesia offline belum terpasang." : offline.reason, action: offline?.state === "missing" ? "download" : undefined },
    { ok: voice === true, title: "Suara bahasa Indonesia", detail: voice === null ? "Memeriksa…" : voice ? "Siap" : "Belum terpasang. Buka Pengaturan › Text-to-speech › Mesin Google › Instal data suara › Indonesia." },
  ] as const;
  const done = items.filter((i) => i.ok).length;
  // The pick is remembered and opened straight away next launch (settings can
  // switch that off). Raba starts with the tutorial the first time.
  const start = (mode: "raba" | "sorot") => {
    setPrefs({ mode });
    if (mode === "raba" && !getPrefs().tutorialSeen) router.push({ pathname: "/tutorial", params: { next: "raba" } });
    else router.push({ pathname: "/live", params: { mode } });
  };
  useEffect(() => {
    const mode = getPrefs().mode;
    if (!ready || openedOnLaunch || !mode) return;
    openedOnLaunch = true;
    router.push({ pathname: "/live", params: { mode } });
  }, [ready]);

  return (
    <ScrollView showsVerticalScrollIndicator={false} style={{ backgroundColor: t.bg }} contentContainerStyle={[styles().page, { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 24 }]}>
      <View style={styles().header}>
        <Logo size={38} on={t.bg === "#0F172A" ? "dark" : "light"} />
        <Text style={[type.title, { color: t.text1, flex: 1 }]} accessibilityRole="header" accessibilityLabel="RabaRuang">
          Raba<Text style={{ color: t.primaryText }}>Ruang</Text>
        </Text>
        <IconButton icon="settings" label="Pengaturan" onPress={() => router.push("/settings")} />
      </View>

      <View style={{ gap: 6, paddingHorizontal: 4 }}>
        <Text style={[type.heading, { color: t.text1 }]} accessibilityRole="header">
          Pilih cara belajar
        </Text>
        <Text style={[type.lead, { color: t.text3 }]}>Semua diproses di ponsel, tanpa internet.</Text>
      </View>

      {done < items.length ? (
        <Card style={{ borderColor: t.warnRing, backgroundColor: t.warnBg, gap: 12 }}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles().bannerHead}>
            <Icon name="download" color={t.warnText} />
            <Text style={[type.label, { color: t.text1, flex: 1 }]}>{`Siapkan offline · ${done} dari ${items.length}`}</Text>
            <Icon name="chevron" color={t.text3} />
          </Pressable>
          {open
            ? items.map((item) => (
                <View key={item.title} style={styles().setupRow}>
                  <Icon name={item.ok ? "ready" : "warning"} color={item.ok ? t.pointText : t.warnText} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[type.label, { color: t.text1, fontSize: 15 }]}>{item.title}</Text>
                    <Text style={[type.small, { color: t.text3 }]}>{item.detail}</Text>
                    {"action" in item && item.action ? <Button type="secondary" label="Unduh bahasa Indonesia" icon="download" onPress={async () => setNote(await downloadIndonesian())} style={{ marginTop: 8 }} /> : null}
                  </View>
                </View>
              ))
            : null}
          {open ? <Button type="ghost" label="Periksa lagi" onPress={refresh} /> : null}
          {note ? <Text style={[type.small, { color: t.text2 }]}>{note}</Text> : null}
        </Card>
      ) : null}

      <Card style={{ gap: 14, borderRadius: 20 }}>
        <View style={{ gap: 4 }}>
          <View style={styles().titleRow}>
            <Text style={[type.display, { color: t.text1 }]}>Raba</Text>
            <Text style={[type.kicker, { color: t.text3, fontSize: 11 }]}>Mode utama</Text>
          </View>
          <Text style={[type.lead, { color: t.text2 }]}>Jelajahi grafik di papan dengan sentuhan, suara, dan getar.</Text>
        </View>
        <Preview />
        <Button type="primary" label="Mulai Raba" trailing="arrow" disabled={!ocr.isReady} onPress={() => start("raba")} />
      </Card>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Sorot. Takarir dan penanda di papan."
        accessibilityState={{ disabled: !ocr.isReady }}
        disabled={!ocr.isReady}
        onPress={() => start("sorot")}
        style={({ pressed }) => [styles().modeRow, pressed && { transform: [{ scale: 0.98 }] }, !ocr.isReady && { opacity: 0.5 }]}
      >
        <View style={styles().iconBox}>
          <Icon name="sorot" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[type.label, { color: t.text1, fontSize: 17, fontWeight: "700" }]}>Sorot</Text>
          <Text style={[type.small, { color: t.text3 }]}>Takarir + penanda di papan</Text>
        </View>
        <Icon name="arrow" color={t.text4} />
      </Pressable>

      {done === items.length ? (
        <View style={styles().ready}>
          <Icon name="ready" size={18} color={t.pointText} />
          <Text style={[type.chip, { color: t.text3 }]}>Siap dipakai offline</Text>
        </View>
      ) : null}

      <Button
        type="ghost"
        label="Coba dengan contoh grafik"
        onPress={() => {
          setReading({ board: SAMPLE_GRAPH, photo: null, texts: [], timings: [] });
          router.push("/board");
        }}
      />
    </ScrollView>
  );
}

// The Raba card previews the real canvas: blue curve, teal finger point, label B.
function Preview() {
  const curve = "M0 128 C70 124 105 34 150 34 S232 118 296 120";
  // The viewBox leaves room above the label, so a wide card never crops it.
  return (
    <View style={styles().preview} accessible={false} importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" viewBox="0 -14 296 164" preserveAspectRatio="xMidYMid slice">
        <Path d={curve} stroke={t.graphGlow} strokeWidth={12} strokeLinecap="round" fill="none" />
        <Path d={curve} stroke={t.graphCurve} strokeWidth={4} strokeLinecap="round" fill="none" />
        <Circle cx={104} cy={66} r={23} fill={t.point} fillOpacity={0.08} />
        <Circle cx={104} cy={66} r={15.4} stroke={t.point} strokeOpacity={0.45} strokeWidth={1.5} fill="none" />
        <Circle cx={104} cy={66} r={7} fill={t.point} stroke="#FFFFFF" strokeWidth={3} />
        <Rect x={137} y={6} width={26} height={20} rx={6} fill={t.labelBg} stroke={t.labelRing} />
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
  bannerHead: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 28 },
  setupRow: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  preview: { height: 150, borderRadius: 14, overflow: "hidden", backgroundColor: t.recess, borderWidth: 1, borderColor: t.line },
  modeRow: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 76, paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface },
  iconBox: { width: 44, height: 44, borderRadius: 12, backgroundColor: t.fill, alignItems: "center", justifyContent: "center" },
  ready: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 },
  }),
);
