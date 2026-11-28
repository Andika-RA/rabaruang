import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useColorScheme } from "react-native";
import { setTelemetryEnabled } from "react-native-executorch";
import { OcrProvider } from "../lib/ocr";
import { forgetOldPhotos } from "../lib/read-board";
import { usePrefs } from "../lib/use-prefs";
import { VlmProvider } from "../lib/vlm-provider";
import { useLessMotion } from "../ui/motion";
import { applyScheme, t } from "../ui/theme";

// Nothing about the student leaves the phone, including model download pings.
setTelemetryEnabled(false);
forgetOldPhotos();

export default function Layout() {
  const prefs = usePrefs();
  const system = useColorScheme();
  // The theme follows the phone unless the student picked one in settings.
  const scheme = prefs.theme === "system" ? (system === "light" ? "light" : "dark") : prefs.theme;
  applyScheme(scheme);
  // Android's own screen transition; a plain fade with less motion.
  const less = useLessMotion();
  return (
    <OcrProvider>
      <VlmProvider>
        <StatusBar style={scheme === "dark" ? "light" : "dark"} />
        {/* A new key remounts every screen, so all of them pick up the palette. */}
        <Stack key={scheme} screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg }, animation: less ? "fade" : "default" }} />
      </VlmProvider>
    </OcrProvider>
  );
}
