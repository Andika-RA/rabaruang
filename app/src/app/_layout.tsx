import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { setTelemetryEnabled } from "react-native-executorch";
import { forgetOldPhotos } from "../lib/read-board";
import { t } from "../ui/theme";

// Nothing about the student leaves the phone, including model download pings.
setTelemetryEnabled(false);
forgetOldPhotos();

export default function Layout() {
  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg }, animation: "fade" }} />
    </>
  );
}
