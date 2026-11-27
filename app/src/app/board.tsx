import { router } from "expo-router";
import { useSpeechRecognitionEvent } from "expo-speech-recognition";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, ScrollView, StyleSheet, Switch, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BoardCanvas } from "../components/BoardCanvas";
import { Button, colors } from "../components/ui";
import { BOARD_WORDS, fixCaption, hitTest, isLine, matchSentence, project, spokenOf, type BoardElement } from "../lib/board";
import { checkOffline, startCaptions, stopCaptions, type Offline } from "../lib/captions";
import { buzz, say, speak, playTone, restTone, stopTone } from "../lib/sound";
import type { Reading } from "../lib/read-board";
import { getReading } from "../lib/store";
import { SURE } from "../lib/vision/scene";

const FINGER = 24; // px either side of a line, about a fingertip
export type Mode = "raba" | "sorot" | "hasil";

// A board from one photo, the gallery or the sample. The live session shows the
// same BoardView under its camera instead.
export default function BoardScreen() {
  const reading = getReading();
  if (!reading) return <Text style={styles.text}>Belum ada papan. Kembali dan foto papan dulu.</Text>;
  return (
    <BoardView
      reading={reading}
      footer={
        reading.photo ? (
          <>
            <Text style={styles.small}>Papan tidak dipantau. Papan ini tetap bisa dijelajahi.</Text>
            <Button label="Mulai kamera (pantau papan)" onPress={() => router.replace("/live")} quiet />
          </>
        ) : null
      }
    />
  );
}

export function BoardView(props: {
  reading: Reading;
  footer?: ReactNode; // shown under the Raba controls
  onMode?: (mode: Mode) => void;
  onTouching?: (touching: boolean) => void;
}) {
  const { reading, footer, onMode, onTouching } = props;
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<Mode>("raba");
  const [active, setActive] = useState<BoardElement | null>(null);
  const [showInk, setShowInk] = useState(true);
  const [screenReader, setScreenReader] = useState(false);

  const [area, setArea] = useState<{ width: number; height: number } | null>(null);

  // Raba and Sorot fit the photo into the space the controls leave, so every
  // button stays on screen on any phone; touch there must not scroll. Hasil
  // scrolls, so the photo takes the full width there.
  const aspect = reading?.photo ? reading.photo.height / reading.photo.width : 0.75;
  const fit = (w: number, h: number) => (w * aspect <= h ? { width: w, height: w * aspect } : { width: h / aspect, height: h });
  const size = mode === "hasil" ? fit(window.width, window.height * 0.55) : area ? fit(area.width, area.height) : null;
  const width = size?.width ?? 0;
  const height = size?.height ?? 0;
  const view = useMemo(() => (width ? project(reading.board, width, height) : null), [reading, width, height]);

  // Captions and tone stop only when the screen closes, not when the board
  // updates mid-lecture.
  useEffect(() => {
    AccessibilityInfo.isScreenReaderEnabled().then(setScreenReader);
    const sub = AccessibilityInfo.addEventListener("screenReaderChanged", setScreenReader);
    return () => {
      sub.remove();
      restTone();
      stopCaptions();
    };
  }, []);
  // Speaks each new board once, but not in Sorot: the microphone would caption it.
  // A board that replaces another says so first.
  const modeNow = useRef<Mode>("raba"); // kept in step by the tab buttons
  const first = useRef(reading);
  useEffect(() => {
    const words = reading.board.found ? reading.board.summary : reading.board.hint;
    if (modeNow.current !== "sorot") speak(reading === first.current ? words : `Papan berubah. ${words}`);
  }, [reading]);

  const { board } = reading;
  // A highlight from the previous board does not carry over to an updated one.
  const shown = active && [...board.lines, ...board.marks].includes(active) ? active : null;

  const canvas = view ? (
    <View style={{ width, height, alignSelf: "center" }}>
      <BoardCanvas photoUri={reading.photo?.uri ?? null} view={view} width={width} height={height} active={shown} showInk={showInk} />
      {mode === "raba" ? (
        <RabaLayer view={view} width={width} height={height} screenReader={screenReader} onActive={setActive} onTouching={onTouching} />
      ) : null}
    </View>
  ) : null;
  const inkSwitch = (
    <View style={styles.row}>
      <Switch value={showInk} onValueChange={setShowInk} accessibilityLabel="Tampilkan hasil baca di foto" />
      <Text style={styles.small}>Tampilkan hasil baca (untuk penguji yang melihat)</Text>
    </View>
  );

  return (
    <View style={[styles.page, { paddingBottom: insets.bottom + 12 }]}>
      <View style={styles.tabs} accessibilityRole="tablist">
        {(["raba", "sorot", "hasil"] as const).map((m) => (
          <Button key={m} label={m === "raba" ? "Raba" : m === "sorot" ? "Sorot" : "Hasil"} onPress={() => { setMode(m); modeNow.current = m; onMode?.(m); setActive(null); stopTone(); }} quiet={mode !== m} />
        ))}
      </View>

      {mode === "hasil" ? (
        <ScrollView contentContainerStyle={styles.scroll}>
          {canvas}
          {inkSwitch}
          <View style={styles.block}>
            <Text style={styles.heading}>{board.title}</Text>
            <Text style={styles.text}>{board.found ? board.summary : board.hint}</Text>
            {board.uncertain ? <Text style={[styles.text, styles.bad]}>{board.uncertain}</Text> : null}
            <Text style={styles.heading}>Waktu (di ponsel ini)</Text>
            {reading.timings.length === 0 ? <Text style={styles.small}>Contoh bawaan, tidak dibaca dari foto.</Text> : null}
            {reading.timings.map((t) => (
              <Text key={t.step} style={styles.text}>{`${t.step}: ${(t.ms / 1000).toFixed(2)} dtk`}</Text>
            ))}
            {reading.timings.length ? (
              <Text style={[styles.text, styles.bold]}>{`Total: ${(reading.timings.reduce((s, t) => s + t.ms, 0) / 1000).toFixed(2)} dtk`}</Text>
            ) : null}
            <Text style={styles.heading}>{`Tulisan terbaca (${reading.texts.length})`}</Text>
            {reading.texts.map((t, i) => (
              <Text key={i} style={[styles.text, t.confidence < SURE && styles.bad]}>{`"${t.text}"  ${(t.confidence * 100).toFixed(0)}%`}</Text>
            ))}
            <Text style={styles.heading}>Garis dan bagian</Text>
            {board.lines.map((l) => (
              <Text key={l.id} style={styles.text}>{`${l.label} (${l.points.length} titik)`}</Text>
            ))}
            {board.marks.map((m) => (
              <Text key={m.id} style={styles.text}>{m.kind === "text" ? `Tulisan: ${m.spoken}` : m.spoken}</Text>
            ))}
          </View>
        </ScrollView>
      ) : (
        <>
          <View style={styles.area} onLayout={(e) => setArea({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
            {canvas}
          </View>
          {inkSwitch}
          {mode === "raba" ? (
            <View style={styles.block}>
              <Text style={styles.now}>{shown ? spokenOf(shown) : "Sentuh dan geser jari di gambar."}</Text>
              <Button label="Dengarkan ringkasan" onPress={() => speak(board.found ? board.summary : board.hint)} quiet />
              {footer}
              {screenReader ? (
                <Text style={styles.small}>TalkBack aktif: label dibacakan TalkBack. Nada mengikuti garis belum tersedia saat TalkBack aktif.</Text>
              ) : null}
            </View>
          ) : (
            <SorotPanel reading={reading} onActive={setActive} />
          )}
        </>
      )}
    </View>
  );
}

// Touch surface for Raba. Without a screen reader, the finger drives tone and
// speech. With TalkBack on, touches become exploration, so every part of the
// board is exposed as its own accessible element instead.
function RabaLayer(props: {
  view: NonNullable<ReturnType<typeof project>>;
  width: number;
  height: number;
  screenReader: boolean;
  onActive: (element: BoardElement | null) => void;
  onTouching?: (touching: boolean) => void;
}) {
  const { view, width, height, screenReader, onActive, onTouching } = props;
  const current = useRef<BoardElement | null>(null);
  const lineTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  function explore(x: number, y: number) {
    const element = hitTest(view, x, y, FINGER);
    if (element && isLine(element)) {
      playTone(element.role, 1 - y / height, x / width);
      buzz();
    } else {
      stopTone();
    }
    if (element === current.current) return;
    current.current = element;
    onActive(element);
    clearTimeout(lineTimer.current);
    if (!element) return;
    if (isLine(element)) {
      lineTimer.current = setTimeout(() => say(element.label), 450);
    } else {
      buzz(true);
      say(element.spoken);
    }
  }

  function leave() {
    onTouching?.(false);
    restTone();
    clearTimeout(lineTimer.current);
    current.current = null;
    onActive(null);
  }

  if (screenReader) {
    const spots = [
      ...view.marks.map((m) => ({ key: m.source.id, label: m.source.spoken, x: m.x - m.w / 2, y: m.y - m.h / 2, w: Math.max(m.w, 44), h: Math.max(m.h, 44) })),
      ...view.lines.flatMap((l) =>
        l.points
          .filter((_, i) => i % Math.max(1, Math.floor(l.points.length / 8)) === 0)
          .map((p, i) => ({ key: `${l.source.id}-${i}`, label: l.source.label, x: p.x - 22, y: p.y - 22, w: 44, h: 44 })),
      ),
    ];
    return (
      <View style={[StyleSheet.absoluteFill, { width, height }]}>
        {spots.map((s) => (
          <View key={s.key} accessible accessibilityLabel={s.label} style={{ position: "absolute", left: s.x, top: s.y, width: s.w, height: s.h }} />
        ))}
      </View>
    );
  }

  return (
    <View
      style={[StyleSheet.absoluteFill, { width, height }]}
      accessibilityLabel="Papan. Geser jari untuk menjelajah."
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => {
        onTouching?.(true);
        explore(e.nativeEvent.locationX, e.nativeEvent.locationY);
      }}
      onResponderMove={(e) => explore(e.nativeEvent.locationX, e.nativeEvent.locationY)}
      onResponderRelease={leave}
      onResponderTerminate={leave}
    />
  );
}

function SorotPanel(props: { reading: Reading; onActive: (element: BoardElement | null) => void }) {
  const { reading } = props;
  const [offline, setOffline] = useState<Offline | null>(null);
  const [listening, setListening] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const [interim, setInterim] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    checkOffline().then(setOffline);
  }, []);

  useSpeechRecognitionEvent("result", (event) => {
    const text = fixCaption(event.results[0]?.transcript ?? "");
    if (!event.isFinal) return setInterim(text);
    setInterim("");
    if (!text) return;
    setLines((previous) => [...previous.slice(-3), text]);
    const match = matchSentence(reading.board, text);
    if (match.how === "named") {
      props.onActive(match.element);
      setNote(`Ditandai: ${spokenOf(match.element)}`);
    } else if (match.how === "pointing") {
      props.onActive(null);
      setNote("Dosen menunjuk sesuatu, tapi kata-katanya tidak menyebut bagian mana. Tidak ditandai.");
    }
  });
  useSpeechRecognitionEvent("end", () => setListening(false));
  useSpeechRecognitionEvent("error", (event) => setNote(`Takarir berhenti: ${event.error} ${event.message}`));

  async function toggle() {
    if (listening) {
      stopCaptions();
      return;
    }
    if (offline?.state !== "ready") return;
    const hints = [...BOARD_WORDS, ...[...reading.board.marks, ...reading.board.lines].flatMap((e) => [e.label, ...e.keywords])];
    try {
      await startCaptions(offline.locale, [...new Set(hints)]);
      setListening(true);
      setNote("");
    } catch (error) {
      setNote(String(error));
    }
  }

  return (
    <View style={styles.block}>
      {offline?.state === "ready" ? (
        <Button label={listening ? "Berhenti" : "Mulai takarir (offline)"} onPress={toggle} />
      ) : (
        <Text style={[styles.text, styles.bad]}>
          {offline === null ? "Memeriksa…" : offline.state === "missing" ? "Bahasa Indonesia offline belum terpasang. Pasang dari layar awal." : offline.reason}
        </Text>
      )}
      <View style={styles.captions} accessibilityLiveRegion="polite">
        {lines.map((line, i) => (
          <Text key={i} style={styles.caption}>{line}</Text>
        ))}
        {interim ? <Text style={[styles.caption, styles.interim]}>{interim}</Text> : null}
        {!lines.length && !interim ? <Text style={styles.small}>Takarir muncul di sini.</Text> : null}
      </View>
      {note ? <Text style={styles.text}>{note}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 12, paddingBottom: 16, backgroundColor: colors.page },
  scroll: { gap: 12, paddingBottom: 32 },
  area: { flex: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  tabs: { flexDirection: "row", gap: 8, padding: 12, paddingBottom: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16 },
  block: { gap: 10, paddingHorizontal: 16 },
  heading: { fontSize: 20, fontWeight: "700", color: colors.ink, marginTop: 8 },
  text: { fontSize: 16, color: colors.ink, lineHeight: 22 },
  bold: { fontWeight: "700" },
  bad: { color: colors.danger },
  small: { fontSize: 14, color: colors.muted, lineHeight: 20, flexShrink: 1 },
  now: { fontSize: 22, fontWeight: "700", color: colors.ink, minHeight: 32 },
  // Newest caption stays at the bottom; older lines slide out of the top.
  captions: { minHeight: 140, maxHeight: 200, overflow: "hidden", justifyContent: "flex-end", padding: 12, borderRadius: 12, backgroundColor: "#0f172a", gap: 6 },
  caption: { fontSize: 22, lineHeight: 30, color: "#ffffff", fontWeight: "600" },
  interim: { color: "#94a3b8" },
});
