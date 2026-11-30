// The text model, loaded once above the navigator, so remounting screens (a
// theme change remounts them all) never reloads the 24 MB model.

import { addEventListener, getLinkingURL } from "expo-linking";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Platform } from "react-native";
import { models, useOpticalCharacterRecognizer } from "react-native-executorch";
import { ocrRequested } from "./photo-link";
import { setRecognizer } from "./store";

// The Mac's Android emulator crashes loading the text model (it advertises SME2
// instructions the host cannot run), so the model is skipped there by default
// and only the UI is testable. Real phones never match this. A test link may
// still ask for it with ?ocr=1: the APK ships 64-bit x86_64 and arm64
// libraries, and the automated Android VM (x86_64, API 30) needs PP-OCRv6 to
// read a test photo.
export const EMULATOR = Platform.OS === "android" && /sdk_gphone|emu64|generic/i.test(String((Platform.constants as { Fingerprint?: string }).Fingerprint ?? ""));

// Whether the model is skipped on this launch. A link that asks for it wins.
export const ocrBlocked = (url: string | null | undefined) => EMULATOR && !ocrRequested(url);

type Ocr = ReturnType<typeof useOpticalCharacterRecognizer>;
const OcrContext = createContext<Ocr | null>(null);

export function OcrProvider({ children }: { children: ReactNode }) {
  // Sticky: once a link has asked for the reader it stays loaded for this run,
  // even if a later link arrives without ?ocr=1.
  const [allowed, setAllowed] = useState(() => ocrRequested(getLinkingURL()));
  useEffect(() => {
    // A link that arrives while the app runs is a callback, not a render, so
    // asking for the reader then is safe.
    const sub = addEventListener("url", ({ url }) => {
      if (ocrRequested(url)) setAllowed(true);
    });
    return () => sub.remove();
  }, []);
  // About 24 MB, downloaded once, then cached on the phone for offline use.
  const ocr = useOpticalCharacterRecognizer(models.ocr.PADDLE.PPOCRV6_SMALL.XNNPACK, { preventLoad: EMULATOR && !allowed });
  useEffect(() => setRecognizer(ocr.recognizeCharacters ?? null), [ocr.recognizeCharacters]);
  return <OcrContext.Provider value={ocr}>{children}</OcrContext.Provider>;
}

export function useOcr(): Ocr {
  const ocr = useContext(OcrContext);
  if (!ocr) throw new Error("useOcr needs OcrProvider");
  return ocr;
}
