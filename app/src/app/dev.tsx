import { router } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getNumbers, getReading } from "../lib/store";
import { SURE } from "../lib/vision/scene";
import { Chip, TopBar } from "../ui/components";
import { t, themed, type } from "../ui/theme";

// For testers, not students: what the phone read and how long it took.
export default function Dev() {
  const insets = useSafeAreaInsets();
  const reading = getReading();
  const s = styles();
  const total = reading ? reading.timings.reduce((sum, x) => sum + x.ms, 0) : 0;
  return (
    <View style={[s.page, { paddingTop: insets.top }]}>
      <TopBar title="Menu developer" subtitle="Untuk penguji, bukan pengguna" chip={<Chip kind="off" label="dev" />} onBack={() => router.back()} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 24 }]}>
        {!reading ? <Text style={[type.body, { color: t.text3 }]}>Belum ada papan yang dibaca.</Text> : null}
        {reading ? (
          <>
            <Block title={reading.timings.length ? "Waktu baca (di ponsel ini)" : "Contoh bawaan, tidak dibaca dari foto"}>
              {reading.timings.map((x) => (
                <Line key={x.step} left={x.step} right={`${(x.ms / 1000).toFixed(2)} dtk`} />
              ))}
              {reading.timings.length ? <Line left="Total" right={`${(total / 1000).toFixed(2)} dtk`} strong /> : null}
            </Block>
            {reading.surface ? (
              <Block title="Permukaan yang dibaca">
                <Line left="Jenis" right={SURFACE_KIND[reading.surface.kind]} />
                <Line left="Keyakinan" right={`${(reading.surface.confidence * 100).toFixed(0)}%`} warn={reading.surface.confidence < 0.45} />
                <Line left="Ukuran" right={`${Math.round(reading.surface.rect.w)} x ${Math.round(reading.surface.rect.h)}`} />
                <Line left="Pita UI disaring" right={String(reading.surface.chrome.length)} warn={reading.surface.chrome.length > 0} />
              </Block>
            ) : null}
            <Block title={`Tulisan terbaca (${reading.texts.length})`}>
              {reading.texts.map((x, i) => (
                <Line key={i} left={`"${x.text}"`} right={`${(x.confidence * 100).toFixed(0)}%`} warn={x.confidence < SURE} />
              ))}
            </Block>
            <Block title="Ringkasan">
              <Text style={[type.small, { color: t.text2 }]}>{reading.board.found ? reading.board.summary : reading.board.hint}</Text>
              {reading.board.uncertain ? <Text style={[type.small, { color: t.warnText }]}>{reading.board.uncertain}</Text> : null}
            </Block>
            <Block title="Garis dan bagian">
              {reading.board.lines.map((l) => (
                <Line key={l.id} left={l.label} right={`${l.points.length} titik`} />
              ))}
              {reading.board.marks.map((m) => (
                <Line key={m.id} left={m.spoken} right={m.kind} warn={m.uncertain} />
              ))}
            </Block>
          </>
        ) : null}
        <Block title="Kamera (cek terakhir)">
          <Text style={[type.small, { color: t.text2 }]}>{getNumbers() || "Belum ada sesi kamera."}</Text>
        </Block>
      </ScrollView>
    </View>
  );
}

const SURFACE_KIND = { screen: "Layar", paper: "Kertas", whiteboard: "Papan tulis", unknown: "Tidak pasti" } as const;

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={[type.kicker, { color: t.text3 }]}>{title}</Text>
      <View style={styles().box}>{children}</View>
    </View>
  );
}

function Line({ left, right, strong, warn }: { left: string; right: string; strong?: boolean; warn?: boolean }) {
  return (
    <View style={styles().line}>
      <Text style={[strong ? type.label : type.small, { color: t.text1, flex: 1 }]}>{left}</Text>
      <Text style={[type.graphLabel, { color: warn ? t.warnText : strong ? t.pointText : t.text2 }]}>{right}</Text>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    page: { flex: 1, backgroundColor: t.bg },
    content: { gap: 20, paddingHorizontal: 16, paddingTop: 8 },
    box: { gap: 8, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface },
    line: { flexDirection: "row", alignItems: "center", gap: 12 },
  }),
);
