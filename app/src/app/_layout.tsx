import { Stack } from "expo-router";
import { setTelemetryEnabled } from "react-native-executorch";
import { forgetOldPhotos } from "../lib/read-board";

// Nothing about the student leaves the phone, including model download pings.
setTelemetryEnabled(false);
forgetOldPhotos();

export default function Layout() {
  return (
    <Stack screenOptions={{ headerTitleStyle: { fontWeight: "700" } }}>
      <Stack.Screen name="index" options={{ title: "RabaRuang (uji coba)" }} />
      <Stack.Screen name="live" options={{ title: "Kamera" }} />
      <Stack.Screen name="board" options={{ title: "Papan" }} />
    </Stack>
  );
}
