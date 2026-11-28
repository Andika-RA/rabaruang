// The text model, loaded once above the navigator, so remounting screens (a
// theme change remounts them all) never reloads the 24 MB model.

import { createContext, useContext, useEffect, type ReactNode } from "react";
import { Platform } from "react-native";
import { models, useOpticalCharacterRecognizer } from "react-native-executorch";
import { setRecognizer } from "./store";

// The Mac's Android emulator crashes loading the text model (it advertises SME2
// instructions the host cannot run), so the model is skipped there and only the
// UI is testable. Real phones never match this.
export const EMULATOR = Platform.OS === "android" && /sdk_gphone|emu64|generic/i.test(String((Platform.constants as { Fingerprint?: string }).Fingerprint ?? ""));

type Ocr = ReturnType<typeof useOpticalCharacterRecognizer>;
const OcrContext = createContext<Ocr | null>(null);

export function OcrProvider({ children }: { children: ReactNode }) {
  // About 24 MB, downloaded once, then cached on the phone for offline use.
  const ocr = useOpticalCharacterRecognizer(models.ocr.PADDLE.PPOCRV6_SMALL.XNNPACK, { preventLoad: EMULATOR });
  useEffect(() => setRecognizer(ocr.recognizeCharacters ?? null), [ocr.recognizeCharacters]);
  return <OcrContext.Provider value={ocr}>{children}</OcrContext.Provider>;
}

export function useOcr(): Ocr {
  const ocr = useContext(OcrContext);
  if (!ocr) throw new Error("useOcr needs OcrProvider");
  return ocr;
}
