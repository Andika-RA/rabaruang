import { CameraView, useCameraPermissions } from "expo-camera";
import { router, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, AppState, Linking, StyleSheet, Text, View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { boardShape, isNewBoard } from "../lib/board";
import { pickAndRead } from "../lib/photo-input";
import { forget, readPhoto, smallGray, type Reading } from "../lib/read-board";
import { speak } from "../lib/sound";
import { getRecognizer, setNumbers, setReading as keepReading } from "../lib/store";
import { checkFrame, inkChanged, judge, LIMITS, moved, needsReread, settled, type FrameCheck, type FrameState } from "../lib/vision/frame";
import { Button, CameraStatus, Chip, IconButton } from "../ui/components";
import { appear, EASE_OUT, useLessMotion } from "../ui/motion";
import { t, tokens, type, themed } from "../ui/theme";
import { BoardView, type Mode } from "./board";

// Before the first reading: guide the camera. After it: watch the board.
type Aim = FrameState | "membaca" | "tidak terbaca";
type Watch = "dipantau" | "membaca" | "diperbarui" | "menunggu" | "lepas" | "foto";

// What the phone says, so a blind student can aim without seeing the screen.
const AIM: Record<Aim, string> = {
  kosong: "Arahkan kamera ke papan.",
  buram: "Gambar buram. Tahan ponsel diam.",
  goyang: "Tahan ponsel diam.",
  siap: "Papan terlihat.",
  membaca: "Papan terlihat. Membaca.",
  "tidak terbaca": "Tidak ada gambar yang terbaca. Dekatkan atau luruskan ponsel ke papan.",
};
const WATCH: Record<Watch, string> = {
  dipantau: "Papan dipantau.",
  membaca: "Membaca perubahan papan…",
  diperbarui: "Papan diperbarui. Tetap dipantau.",
  menunggu: "Papan berubah. Ketuk Muat papan baru untuk memuatnya.",
  lepas: "Papan tidak terlihat. Perubahan tidak dipantau. Papan terakhir tetap bisa dijelajahi.",
  foto: "Papan dari foto. Kamera tidak dipantau.",
};
const REPEAT_MS = 6000; // repeat an unchanged aiming hint this often
const CHECK_SIDE = 240; // px, enough to judge sharpness, motion and ink quickly
const RETRY_MS = 500; // wait after a failed frame before trying again
// While watching, rest between checks: a photo every second for a whole
// lecture made testers' phones hot, and a change can wait a few seconds.
const WATCH_REST_MS = 1000;
const MAX_FAILURES = 3; // failed frames in a row before the error is shown

// Picks the smallest picture size whose long side is at least 1280 px, so each
// check is cheap but a reading still has enough detail for handwriting. Only
// the sensor's own 4:3 shape counts when there is one: on a Galaxy A55, asking
// for 1280x720 gave 960x720 photos, too small to read an axis name.
function pickSize(sizes: string[]) {
  const parsed = sizes
    .map((s) => ({ s, dims: s.split("x").map(Number) }))
    .filter(({ dims }) => dims.length === 2 && dims.every((d) => d > 0))
    .map(({ s, dims }) => ({ s, long: Math.max(dims[0]!, dims[1]!), short: Math.min(dims[0]!, dims[1]!) }))
    .sort((a, b) => a.long - b.long);
  const fourThree = parsed.filter((p) => Math.abs(p.long / p.short - 4 / 3) < 0.02);
  const pool = fourThree.length ? fourThree : parsed;
  return (pool.find((p) => p.long >= 1280) ?? pool.at(-1))?.s;
}

// The status chip shown on the board while the camera watches it.
const WATCH_CHIP: Record<Watch, { kind: "tealPulse" | "tealStill" | "amber" | "off"; label: string }> = {
  dipantau: { kind: "tealPulse", label: "Dipantau" },
  membaca: { kind: "tealPulse", label: "Membaca…" },
  diperbarui: { kind: "tealStill", label: "Diperbarui" },
  menunggu: { kind: "amber", label: "Papan berubah" },
  lepas: { kind: "off", label: "Tidak dipantau" },
  foto: { kind: "tealStill", label: "Dari foto" },
};

export default function Live() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ mode?: string }>();
  const startMode: Mode = params.mode === "sorot" ? "sorot" : "raba";
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  // Back from Android's settings (after "Buka Pengaturan"): check again, so a
  // camera turned on there is picked up without leaving this screen.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") getPermission();
    });
    return () => sub.remove();
  }, [getPermission]);
  const camera = useRef<CameraView>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [pictureSize, setPictureSize] = useState<string | undefined>();
  const [aim, setAim] = useState<Aim>("kosong");
  const [check, setCheck] = useState<FrameCheck | null>(null);
  const [checks, setChecks] = useState(0);
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const [pickNote, setPickNote] = useState("");

  // The board being explored updates by itself, but never under the finger: a
  // newer board waits until the finger lifts.
  const [reading, setReading] = useState<Reading | null>(null);
  const [watch, setWatch] = useState<Watch>("dipantau");
  const current = useRef<Reading | null>(null);
  const waiting = useRef<Reading | null>(null);
  const mode = useRef<Mode>(startMode);
  // While the board is explored, status lines go through TalkBack when it is
  // on, so the two voices never talk over each other. Aiming hints still speak.
  const screenReader = useRef(false);
  useEffect(() => {
    AccessibilityInfo.isScreenReaderEnabled().then((on) => (screenReader.current = on));
    const sub = AccessibilityInfo.addEventListener("screenReaderChanged", (on) => (screenReader.current = on));
    return () => sub.remove();
  }, []);
  const touchingRef = useRef(false);
  const applyRef = useRef<(next: Reading) => void>(() => {});
  const showRef = useRef<(next: Watch) => void>(() => {});
  // A picked photo is read outside the camera loop and handed to it: adopted
  // at once while the loop runs, or held here until the camera is ready.
  const pickingRef = useRef(false);
  const liveRef = useRef(false);
  const adoptRef = useRef<(next: Reading) => void>(() => {});
  const picked = useRef<Reading | null>(null);
  const pickedVersion = useRef(0); // bumped so a frame read before the pick is dropped
  const announceRef = useRef<(text: string) => void>(() => {});
  // The "Ada papan baru" card and its spoken hint come together, never while a
  // finger is on the board (the card changes the layout under it).
  const showNewBoard = (next: Reading) => {
    setNewBoard(next);
    announceRef.current("Papan berubah. Ketuk Muat papan baru untuk memuatnya.");
  };
  // In Raba a newer board never replaces the one under the student's finger by
  // itself: it waits for "Muat papan baru". A board put off with "Nanti" is
  // remembered, so the next re-read does not offer it again.
  const dismissed = useRef(new Set<string>());
  const [newBoard, setNewBoard] = useState<Reading | null>(null);
  const accept = () => {
    const next = waiting.current;
    setNewBoard(null);
    if (next) applyRef.current(next);
  };
  const putOff = () => {
    const next = waiting.current;
    setNewBoard(null);
    if (!next) return;
    dismissed.current.add(boardShape(next.board));
    waiting.current = null;
    if (next.photo) forget(next.photo.uri);
    showRef.current("dipantau");
  };

  // A photo from the gallery is read exactly like a camera frame. While the
  // loop runs it adopts the board on its next frame; before that, the picked
  // reading waits in a ref so the camera cannot replace it when it starts.
  const choosePhoto = async () => {
    if (pickingRef.current) return;
    const recognize = getRecognizer();
    if (!recognize) {
      setPickNote("Model baca tulisan belum siap. Tunggu sebentar, lalu coba lagi.");
      return;
    }
    pickingRef.current = true;
    setPicking(true);
    setPickNote("");
    try {
      const pickedPhoto = await pickAndRead(recognize);
      if (pickedPhoto.kind === "cancelled") return;
      if (pickedPhoto.kind === "failed") {
        setPickNote(pickedPhoto.message);
        return;
      }
      pickedVersion.current += 1; // a frame already being read is stale now
      if (liveRef.current) adoptRef.current(pickedPhoto.reading);
      else {
        picked.current = pickedPhoto.reading;
        keepReading(pickedPhoto.reading);
        setReading(pickedPhoto.reading);
      }
    } finally {
      pickingRef.current = false;
      setPicking(false);
    }
  };

  // The camera is asked for from the explainer's button, never on mount: the
  // student reads why first, and a "deny" does not bring the dialog back.

  useEffect(() => {
    if (!cameraReady) return;
    let alive = true;
    let previous: Awaited<ReturnType<typeof smallGray>> | null = null;
    let steady = 0;
    let announced = { text: "", at: 0 };
    let inks: number[] = [];
    let inkAtRead = 0;
    // How far the ink's places moved since the last reading, per recent frame.
    let moves: number[] = [];
    let placesAtRead: Float32Array = new Float32Array(0);
    let readAt = 0;
    let seenAt = Date.now();
    let watching: Watch = "dipantau";
    let fromPhoto = false; // a picked photo is shown, not watched
    let candidate = ""; // a different board read once, applied when read again
    // A different board read because the board changed, applied when the next
    // frame shows the board still as photographed.
    let pending: Reading | null = null;
    // A reading keeps its photo on disk to show it. One that is not shown, or
    // no longer, is deleted: these are photos of a classroom.
    const drop = (r: Reading | null) => {
      if (r?.photo) forget(r.photo.uri);
    };

    // Spoken only outside Sorot: there the microphone would caption it, and the
    // status is on screen anyway.
    const announce = (text: string, repeat = false) => {
      const now = Date.now();
      if (text === announced.text && (!repeat || now - announced.at < REPEAT_MS)) return;
      announced = { text, at: now };
      if (mode.current === "sorot") return;
      // One voice: through TalkBack when it is on, otherwise the app speaks.
      if (screenReader.current) AccessibilityInfo.announceForAccessibility(text);
      else speak(text);
    };
    const show = (next: Watch) => {
      if (next === watching) return;
      watching = next;
      setWatch(next);
      if (next === "lepas") announce(WATCH[next]);
      if (next === "dipantau") announced = { text: "", at: 0 };
    };

    // Take a picked photo as this session's board, and throw away a camera
    // reading that was still in flight or waiting to be offered.
    const adopt = (next: Reading) => {
      if (pending) drop(pending);
      pending = null;
      candidate = "";
      fromPhoto = true;
      applyRef.current(next);
      show("foto");
    };

    // One frame: check it, and read the board when it is worth it. A failed
    // frame must not end the session: the camera restarts when its picture
    // size is set, and phones drop a capture now and then.
    const step = async () => {
      if (fromPhoto) return; // the chosen photo is not monitored
      const version = pickedVersion.current; // a pick during this frame makes it stale
      // A finger on the board: no change is applied now anyway, so the camera
      // rests until it lifts.
      if (current.current && touchingRef.current) return;
      const waitingPick = picked.current;
      if (waitingPick) {
        picked.current = null;
        adopt(waitingPick);
        return; // a frame taken now would only re-read the same board
      }
      const recognize = getRecognizer();
      if (!recognize) throw new Error("Model baca tulisan belum siap. Kembali dan tunggu sampai siap.");
      const picture = await camera.current?.takePictureAsync({ quality: 0.8, shutterSound: false });
      if (!picture) throw new Error("Kamera belum siap.");
      try {
        if (!alive) return;
        const gray = await smallGray(picture.uri, CHECK_SIDE);
        // A photo chosen while this frame was being taken wins: do not spend
        // seconds reading the room over it.
        if (fromPhoto || version !== pickedVersion.current) return;
        const frame = checkFrame(gray, previous);
        const result = judge(frame, steady);
        previous = gray;
        steady = result.steady;
        setCheck(frame);
        setChecks((n) => n + 1);
        setNumbers(`tajam ${frame.sharpness.toFixed(0)} · tinta ${(frame.ink * 100).toFixed(1)}% · gerak ${(frame.change * 100).toFixed(0)}%`);
        const now = Date.now();

        if (!current.current) {
          // Aiming: read as soon as the board is sharp and still.
          if (result.state !== "siap") {
            setAim(result.state);
            announce(AIM[result.state], true);
            return;
          }
          setAim("membaca");
          announce(AIM.membaca);
          const first = await readPhoto({ uri: picture.uri, width: picture.width, height: picture.height }, recognize);
          if (!alive || version !== pickedVersion.current) return drop(first);
          if (!first.board.found) {
            drop(first);
            setAim("tidak terbaca");
            announce(AIM["tidak terbaca"]);
            steady = 0;
            return;
          }
          current.current = first;
          keepReading(first);
          if (__DEV__) console.log("RabaRuang board:", first.board.summary);
          inks = [frame.ink];
          inkAtRead = frame.ink;
          placesAtRead = frame.places;
          moves = [];
          readAt = seenAt = Date.now();
          setReading(first);
          return;
        }

        // Watching: the board is out of view only when there is no board or the
        // picture is blurred. A shaky hand still sees it.
        if (result.state === "kosong" || result.state === "buram") {
          if (now - seenAt > LIMITS.lostMs) show("lepas");
          return;
        }
        // Unlike aiming, watching does not wait for a still phone: a hand-held
        // phone shifts a few pixels every frame (seen on a Galaxy A55: motion
        // 70-96% for minutes), so a change was never read. A sharp frame is
        // readable, and a view caught mid-move is not applied: it fails the
        // still-frame or the two-reading check below.
        seenAt = now;
        if (watching === "lepas") show(waiting.current ? "menunggu" : "dipantau");
        inks = [...inks, frame.ink].slice(-LIMITS.inkFrames);
        moves = [...moves, moved(frame.places, placesAtRead)].slice(-LIMITS.inkFrames);
        const inkNow = settled(inks);
        const changed = inkChanged(inkNow, inkAtRead, settled(moves));
        // Reading the board again would take as long as the first reading
        // (seen on a Galaxy A55: 11 s each, so a new board took 30 s). A board
        // that has not moved since its photo was read the way it is now.
        if (pending) {
          const next = pending;
          pending = null;
          if (!changed) {
            candidate = "";
            return offer(next);
          }
          drop(next);
        }
        if (touchingRef.current || waiting.current) return;
        const confirming = candidate !== "" && now - readAt >= LIMITS.rereadMinMs;
        if (!confirming && !needsReread(changed, now - readAt)) return;
        const before = watching;
        show("membaca");
        const next = await readPhoto({ uri: picture.uri, width: picture.width, height: picture.height }, recognize);
        if (!alive || version !== pickedVersion.current) return drop(next);
        // Measured from the photo just read, like the places: the median of
        // recent frames still holds the board before a change, so the next
        // still frame would look changed (seen on a Galaxy A55: every new board
        // was read twice).
        inks = [frame.ink];
        inkAtRead = frame.ink;
        placesAtRead = frame.places;
        moves = [];
        readAt = seenAt = Date.now();
        show(before === "diperbarui" ? "diperbarui" : "dipantau");
        // Same drawing read again (a drifting hand, a safety re-read): keep the
        // board the user knows. A different board is applied once it is read
        // twice in a row, or, when the board looked changed, sooner if the
        // next frame shows it still: one misread never replaces a good board.
        // Moire can make a still drawing with little ink look changed (seen on
        // a Galaxy A55: a thin square's ink share varied 40% between frames);
        // then the second reading confirms it.
        const shape = next.board.found ? boardShape(next.board) : "";
        const known = boardShape(current.current.board);
        const different = isNewBoard(shape, known, dismissed.current);
        if (different && shape === candidate) {
          candidate = "";
          offer(next);
        } else if (different && changed) {
          candidate = shape;
          pending = next;
        } else {
          candidate = different ? shape : "";
          drop(next);
        }
      } finally {
        forget(picture.uri);
      }
    };

    liveRef.current = true;
    adoptRef.current = adopt;

    (async () => {
      let failures = 0;
      while (alive) {
        try {
          await step();
          failures = 0;
          setError("");
          if (current.current) await new Promise((done) => setTimeout(done, WATCH_REST_MS));
        } catch (e) {
          failures += 1;
          if (failures >= MAX_FAILURES) setError(`${String(e)} (gagal ${failures}× berturut-turut, mencoba lagi)`);
          await new Promise((done) => setTimeout(done, RETRY_MS));
        }
      }
    })();

    // Sorot applies a new board at once (nothing is under a finger there).
    // Raba holds it until the student loads it.
    const offer = (next: Reading) => {
      if (mode.current === "sorot") return applyRef.current(next);
      if (waiting.current && waiting.current !== next) drop(waiting.current);
      waiting.current = next;
      // The card appears once the finger lifts: it changes the layout, and the
      // board must not move under the finger.
      show("menunggu");
      if (!touchingRef.current) showNewBoard(next);
    };
    showRef.current = show;
    announceRef.current = announce;

    applyRef.current = (next: Reading) => {
      const old = current.current;
      current.current = next;
      keepReading(next);
      dismissed.current.clear(); // put-off boards were relative to the old one
      if (__DEV__) console.log("RabaRuang board:", next.board.summary);
      waiting.current = null;
      setReading(next);
      show("diperbarui");
      drop(old);
    };

    return () => {
      alive = false;
      liveRef.current = false;
      adoptRef.current = () => {};
      drop(current.current);
      drop(waiting.current);
      drop(pending);
      drop(picked.current);
      current.current = null;
      waiting.current = null;
      picked.current = null;
    };
  }, [cameraReady]);

  if (!permission) return null;
  if (!permission.granted) {
    return (
      <View style={[styles().page, { paddingTop: insets.top + 60, paddingBottom: insets.bottom + 24 }]}>
        <Text style={[type.heading, { color: t.text1 }]} accessibilityRole="header">
          RabaRuang perlu kamera untuk membaca papan
        </Text>
        <Text style={[type.lead, { color: t.text2 }]}>Gambar diproses di ponsel, tidak dikirim ke mana pun, dan dihapus setelah dibaca.</Text>
        {!permission.canAskAgain ? <Text style={[type.lead, { color: t.warnText }]}>Izin kamera ditolak. Nyalakan di Pengaturan › Aplikasi › RabaRuang › Izin.</Text> : null}
        <View style={{ flex: 1 }} />
        {permission.canAskAgain ? (
          <Button type="primary" label="Izinkan kamera" onPress={requestPermission} />
        ) : (
          <Button type="primary" label="Buka Pengaturan" onPress={() => Linking.openSettings()} />
        )}
        <Button type="ghost" label="Kembali" onPress={() => router.back()} />
      </View>
    );
  }

  const numbers = check
    ? `Cek ke-${checks} · tajam ${check.sharpness.toFixed(0)} · tinta ${(check.ink * 100).toFixed(1)}% · gerak ${(check.change * 100).toFixed(0)}%`
    : "Menyiapkan kamera…";
  const found = aim === "siap" || aim === "membaca";
  const tone = aim === "tidak terbaca" ? "warn" : found ? "active" : "hint";
  const chip = WATCH_CHIP[watch];

  // The camera stays mounted in the same place for the whole session: full
  // screen while aiming, then small and hidden behind the board while it keeps
  // watching. Only its style changes, so it is never remounted.
  return (
    <View style={styles().fill}>
      <View
        style={reading ? styles().hidden : styles().fill}
        pointerEvents="none"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
      >
        <CameraView
          ref={camera}
          style={styles().fill}
          facing="back"
          animateShutter={false}
          pictureSize={pictureSize}
          onCameraReady={async () => {
            const sizes = (await camera.current?.getAvailablePictureSizesAsync()) ?? [];
            setPictureSize(pickSize(sizes));
            setCameraReady(true);
          }}
        />
      </View>

      {reading ? (
        // The board fades in over the camera, then draws itself.
        <Animated.View entering={appear} style={StyleSheet.absoluteFill}>
          <BoardView
            reading={reading}
            mode={startMode}
            chip={<Chip kind={chip.kind} label={chip.label} icon={chip.kind === "amber" ? "warning" : undefined} />}
            notice={error ? <Text style={[type.small, styles().error]}>{error}</Text> : null}
            pending={newBoard ? { onLoad: accept, onLater: putOff } : null}
            onTouching={(touching) => {
              touchingRef.current = touching;
              if (!touching && waiting.current && !newBoard) showNewBoard(waiting.current);
            }}
          />
        </Animated.View>
      ) : (
        <View style={[StyleSheet.absoluteFill, { paddingTop: insets.top, paddingBottom: insets.bottom + 24 }]}>
          {/* The camera picture is always dark-framed, whatever the theme. */}
          <StatusBar style="light" />
          <View style={styles().cameraTop}>
            <IconButton icon="close" label="Tutup kamera" onCamera onPress={() => router.back()} />
            <Chip kind="neutral" icon="camera" label="Kamera aktif · offline" />
          </View>
          <FrameGuide found={found} />
          <View style={styles().cameraBottom}>
            <CameraStatus
              tone={tone}
              kicker={startMode === "sorot" ? "Status" : "Diucapkan"}
              title={AIM[aim]}
              detail={error || (found ? "Tahan ponsel tetap diam" : undefined)}
              busy={aim === "membaca"}
            />
            <Button
              type="secondary"
              onCamera
              icon="image"
              label={picking ? "Membaca foto…" : "Pilih foto"}
              disabled={picking || aim === "membaca"}
              onPress={choosePhoto}
            />
            {pickNote ? (
              <Text style={[type.small, { color: tokens.dark.dangerText }]} accessibilityLiveRegion="polite">
                {pickNote}
              </Text>
            ) : null}
            {__DEV__ ? <Text style={[type.small, { color: t.text4 }]}>{numbers}</Text> : null}
          </View>
        </View>
      )}
    </View>
  );
}

// Corner guides: white while searching, teal once a board is found, when they
// also close in a little, like a camera locking focus.
function FrameGuide({ found }: { found: boolean }) {
  const less = useLessMotion();
  return (
    <Animated.View
      style={[styles().guide, { transform: [{ scale: found || less ? 1 : 1.04 }], transitionProperty: "transform", transitionDuration: 260, transitionTimingFunction: EASE_OUT }]}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width="100%" height="100%" viewBox="0 0 324 290" preserveAspectRatio="none">
        <Path
          d="M4 36V4h32M288 4h32v32M320 254v32h-32M36 286H4v-32"
          stroke={found ? t.point : "#FFFFFF"}
          strokeOpacity={found ? 1 : 0.55}
          strokeWidth={4}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </Svg>
    </Animated.View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
  fill: { flex: 1 },
  page: { flex: 1, gap: 12, paddingHorizontal: 20, backgroundColor: t.bg },
  hidden: { position: "absolute", left: 0, top: 0, width: 72, height: 96 },
  cameraTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 6 },
  guide: { flex: 1, marginHorizontal: 18, marginVertical: 40 },
  cameraBottom: { gap: 8, paddingHorizontal: 16 },
  error: { color: t.dangerText, paddingHorizontal: 16, paddingBottom: 8 },
  }),
);
