import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { models, useOpticalCharacterRecognizer } from "react-native-executorch";
import { Button, colors } from "../components/ui";
import { SAMPLE_GRAPH } from "../lib/board";
import { checkOffline, downloadIndonesian, type Offline } from "../lib/captions";
import { readPhoto } from "../lib/read-board";
import { findIndonesianVoice, speak } from "../lib/sound";
import { setReading, setRecognizer } from "../lib/store";

export default function Home() {
  // About 24 MB, downloaded once, then cached on the phone for offline use.
  const ocr = useOpticalCharacterRecognizer(models.ocr.PADDLE.PPOCRV6_SMALL.XNNPACK);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [offline, setOffline] = useState<Offline | null>(null);
  const [voice, setVoice] = useState<boolean | null>(null);

  useEffect(() => setRecognizer(ocr.recognizeCharacters ?? null), [ocr.recognizeCharacters]);

  const refreshOffline = useCallback(() => {
    checkOffline().then(setOffline);
    findIndonesianVoice().then(setVoice, () => setVoice(false));
  }, []);
  useEffect(refreshOffline, [refreshOffline]);

  async function read(from: "camera" | "library") {
    const recognize = ocr.recognizeCharacters;
    if (!recognize) return;
    if (from === "camera") {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) return setNote("Izin kamera ditolak.");
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.9 };
    const result = from === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    const asset = result.canceled ? null : result.assets[0];
    if (asset) await readAsset(asset);
  }

  async function readAsset(asset: { uri: string; width: number; height: number }) {
    const recognize = ocr.recognizeCharacters;
    if (!recognize) return;
    setBusy(true);
    setNote("");
    speak("Membaca papan");
    try {
      const reading = await readPhoto({ uri: asset.uri, width: asset.width, height: asset.height }, recognize);
      setReading(reading);
      router.push("/board");
    } catch (error) {
      setNote(`Gagal membaca: ${String(error)}`);
      speak("Gagal membaca papan. Coba foto lagi.");
    } finally {
      setBusy(false);
    }
  }

  // Development only: a test photo opened by link, so a test run never opens
  // the tester's gallery (rabaruang://?photo=file:///…&width=899&height=1599).
  const test = useLocalSearchParams<{ photo?: string; width?: string; height?: string }>();
  const ready = ocr.isReady;
  useEffect(() => {
    if (__DEV__ && ready && test.photo) void readAsset({ uri: test.photo, width: Number(test.width), height: Number(test.height) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per link, when the reader is ready
  }, [ready, test.photo]);

  function openSample() {
    setReading({ board: SAMPLE_GRAPH, photo: null, texts: [], timings: [] });
    router.push("/board");
  }

  const ocrStatus = ocr.error
    ? `Model baca tulisan gagal dimuat: ${String(ocr.error)}`
    : ocr.isReady
      ? "Model baca tulisan siap. Bekerja tanpa internet."
      : `Mengunduh model baca tulisan (24 MB)… ${Math.round(ocr.downloadProgress)}% (sekali saja, butuh internet)`;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={styles.lead}>Arahkan kamera ke papan, lalu jelajahi dengan jari (Raba) atau ikuti takarir dosen (Sorot). Semua diproses di ponsel.</Text>

      <View style={styles.card}>
        <Text style={styles.heading}>1. Baca papan</Text>
        <Text style={[styles.status, ocr.error && styles.bad]}>{ocrStatus}</Text>
        {busy ? (
          <View style={styles.row} accessible accessibilityLabel="Sedang membaca papan">
            <ActivityIndicator size="large" />
            <Text style={styles.status}>Membaca papan…</Text>
          </View>
        ) : (
          <>
            <Button label="Mulai sesi kamera (pantau papan)" onPress={() => router.push("/live")} disabled={!ocr.isReady} />
            <Button label="Foto papan sekali" onPress={() => read("camera")} disabled={!ocr.isReady} quiet />
            <Button label="Pilih foto dari galeri" onPress={() => read("library")} disabled={!ocr.isReady} quiet />
          </>
        )}
        <Button label="Buka contoh grafik (bukan hasil baca)" onPress={openSample} quiet />
        {note ? <Text style={[styles.status, styles.bad]}>{note}</Text> : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.heading}>2. Takarir offline (Sorot)</Text>
        <Text style={[styles.status, offline?.state !== "ready" && styles.bad]}>
          {offline === null
            ? "Memeriksa…"
            : offline.state === "ready"
              ? `Bahasa Indonesia offline terpasang (${offline.locale}). Takarir bisa jalan tanpa internet.`
              : offline.state === "missing"
                ? "Bahasa Indonesia offline belum terpasang. Takarir tidak akan dimulai sampai terpasang."
                : offline.reason}
        </Text>
        {offline?.state === "missing" ? (
          <Button label="Unduh bahasa Indonesia offline" onPress={async () => setNote(await downloadIndonesian())} />
        ) : null}
        <Button label="Periksa lagi" onPress={refreshOffline} quiet />
      </View>

      <View style={styles.card}>
        <Text style={styles.heading}>3. Suara bahasa Indonesia</Text>
        <Text style={[styles.status, voice === false && styles.bad]}>
          {voice === null
            ? "Memeriksa…"
            : voice
              ? "Suara bahasa Indonesia terpasang."
              : "Suara bahasa Indonesia belum terpasang, jadi ponsel membaca dengan suara bahasa Inggris. Pasang di Pengaturan › Text-to-speech › Mesin Google › Instal data suara › Indonesia, lalu tekan Periksa lagi."}
        </Text>
        <Button label="Coba suara" onPress={() => speak("Titik B, harga sembilan. Ada 2 sumbu dan 1 kurva.")} quiet />
      </View>

      <Text style={styles.small}>Uji coba: hasil baca belum diverifikasi. Untuk menguji tanpa internet, nyalakan mode pesawat setelah model terunduh.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 16, backgroundColor: colors.page },
  lead: { fontSize: 18, color: colors.ink, lineHeight: 26 },
  card: { gap: 12, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.line },
  heading: { fontSize: 20, fontWeight: "700", color: colors.ink },
  status: { fontSize: 16, color: colors.muted, lineHeight: 22 },
  bad: { color: colors.danger },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56 },
  small: { fontSize: 14, color: colors.muted, lineHeight: 20 },
});
