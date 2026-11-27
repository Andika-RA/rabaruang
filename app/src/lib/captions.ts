// Offline Indonesian captions through Android's own speech recognizer.
// Rule from the plan: never start unless the Indonesian offline pack is
// installed, because requiresOnDeviceRecognition only applies where the phone
// supports it, and starting anyway could send audio to the cloud.

import { ExpoSpeechRecognitionModule } from "expo-speech-recognition";

export type Offline =
  | { state: "ready"; locale: string }
  | { state: "missing" }
  | { state: "unsupported"; reason: string };

// Android still names Indonesian "in" in some places, and "id" in others.
const isIndonesian = (locale: string) => /^(id|in)([-_]|$)/i.test(locale);

export async function checkOffline(): Promise<Offline> {
  if (!ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) {
    return { state: "unsupported", reason: "Ponsel ini tidak punya pengenal suara offline (perlu Android 13 atau lebih baru)." };
  }
  try {
    const { installedLocales } = await ExpoSpeechRecognitionModule.getSupportedLocales({});
    const locale = installedLocales.find(isIndonesian);
    return locale ? { state: "ready", locale } : { state: "missing" };
  } catch (error) {
    return { state: "unsupported", reason: `Tidak bisa memeriksa bahasa offline (${String(error)}).` };
  }
}

export async function downloadIndonesian(): Promise<string> {
  try {
    const { status } = await ExpoSpeechRecognitionModule.androidTriggerOfflineModelDownload({ locale: "id-ID" });
    return status === "download_success"
      ? "Bahasa Indonesia offline terpasang."
      : status === "download_scheduled"
        ? "Unduhan dijadwalkan. Tunggu sebentar, lalu periksa lagi."
        : "Ikuti layar unduhan dari Android, lalu periksa lagi.";
  } catch (error) {
    return `Unduhan gagal (${String(error)}).`;
  }
}

export async function startCaptions(locale: string, hints: string[]) {
  const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
  if (!permission.granted) throw new Error("Izin mikrofon ditolak.");
  ExpoSpeechRecognitionModule.start({
    lang: locale,
    interimResults: true,
    continuous: true,
    requiresOnDeviceRecognition: true,
    addsPunctuation: true,
    contextualStrings: hints.slice(0, 50),
  });
}

export function stopCaptions() {
  ExpoSpeechRecognitionModule.stop();
}
