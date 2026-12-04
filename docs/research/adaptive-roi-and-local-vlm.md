# ROI Adaptif, Tata Bahasa Grafik, dan Verdict VLM Lokal

> **Konteks:** RabaRuang `main` @ `d055831` (working tree). Baseline uji `bun test src` **132/132 lulus** (`vision.test.ts` 88). Dokumen ini adalah kelanjutan dari [`vision-pipeline-strategy.md`](./vision-pipeline-strategy.md) yang sudah menangani `F1–F5`/`G1–G4` (sumbu terpotong, marker `X` hilang, seam `VisionEnhancer` mati). Fokus di sini adalah **kegagalan baru yang berbeda kelas**: foto layar laptop berisi grafik garis, di mana pipeline membaca seluruh UI, mengarang tick, dan menyebut kurva *“parabola condong ke kanan”* padahal kurvanya piecewise-linear dengan dip dan dataran.
>
> **Perangkat target:** `TECNO_LJ8k` = TECNO Pova Curve 5G — Dimensity 7300 Ultimate (4×A78 2.5 GHz + 4×A55 2.0 GHz), Mali-G615 MC2, **8 GB RAM** (varian dasar 6 GB), Android 15 / HiOS 15, 5500 mAh ([spesifikasi resmi TECNO](https://www.tecno-mobile.com/phones/tech-specs/techspecs/pova-curve-5g/), [GSMArena](https://www.gsmarena.com/tecno_pova_curve_hands_on-review-2845.php)). Angka yang belum diukur di perangkat ini ditandai **[belum terverifikasi]**; angka yang berasal dari arsip commit ditandai **[bukti arsip]**.

---

## 0. Ringkasan Eksekutif

1. **Akar masalahnya bukan “OCR kurang pintar”, melainkan tidak ada batas objek.** Pipeline saat ini bersifat *global-scope*: satu foto 1280 px di-OCR seluruhnya ([`read-board.ts:93-104`](../../app/src/lib/read-board.ts#L93-L104)), lalu seluruh foto dianggap papan oleh `findInk` ([`ink.ts:981-990`](../../app/src/lib/vision/ink.ts#L981-L990)). Tidak ada ROI, tidak ada deteksi “kanvas grafik”, tidak ada kelas teks “chrome UI”.
2. **Filter OCR tidak punya konteks.** `looksLikeText` hanya menolak CJK dan kotak yang jelas memanjang ([`scene.ts:19-24`](../../app/src/lib/vision/scene.ts#L19-L24)), sehingga `Esc`, `CO`, `GD`, `ADVAN`, `Backspace` lolos sebagai “tulisan papan”.
3. **Tick sumbu = “angka apa pun yang dekat sumbu”.** `scaleOf` menerima semua `NUMBER` dalam radius `0.09 × diagonal` tanpa memeriksa baris, langkah, atau konteks ([`scene.ts:93`](../../app/src/lib/vision/scene.ts#L93), [`scene.ts:124-140`](../../app/src/lib/vision/scene.ts#L124-L140)). Inilah mengapa `9,1` dari URL dan `7,6` dari kalimat menjadi label sumbu.
4. **Tick karangan diberi label “yakin”.** `unreadMarks` menebak goresan tegak sebagai `1`/`-1` ([`scene.ts:151+`](../../app/src/lib/vision/scene.ts#L151)), dan [`read-board.ts:129`](../../app/src/lib/read-board.ts#L129) menyuntikkannya dengan `confidence = SURE`. Ini melanggar keputusan produk *“never a guess”* ([`technical-plan.md:70`](../../docs/technical-plan.md#L70)).
5. **Kurva direduksi menjadi 1–3 kata arah, lalu dicocokkan ke templat parabola.** `trend()` membuang perubahan di bawah `4%` tinggi **foto** ([`scene.ts:593-607`](../../app/src/lib/vision/scene.ts#L593-L607), [`scene.ts:870`](../../app/src/lib/vision/scene.ts#L870)), dan `classifyCurve` menyebut “parabola” hanya dari dua kata `naik`/`turun` **tanpa pernah mencocokkan parabola** ([`interpret.ts:63-73`](../../app/src/lib/vision/interpret.ts#L63-L73)). Marker vertex tidak pernah menjadi model data, jadi dip 20→15 dan dataran 50→50 tidak mungkin terlihat.
6. **Verdict VLM lokal:** *didukung* oleh `react-native-executorch@0.11.0` (API chat multimodal + model `LFM2_5_VL_450M`), tetapi *tidak layak* untuk jalur baca. Input dikunci `[1,3,512,512]` letterbox ([`models.ts:2204-2214`](../../app/node_modules/react-native-executorch/src/models.ts#L2204-L2214)); build app **XNNPACK-only, Vulkan mati** ([`package.json:53-60`](../../app/package.json#L53-L60), [`rne-build-config.json:1-8`](../../app/node_modules/react-native-executorch/rne-build-config.json#L1-L8)); percobaan terakhir di app ini turun ke 256 px/160 token + timeout 20 s lalu dihapus (`0274c00`, `c059217`) **[bukti arsip]**. Rekomendasi: **CV+OCR adaptif sebagai tulang punggung**, VLM hanya *enhancer* asinkron opt-in dan **hanya menerima crop kanvas**, bukan foto utuh.

---

## 1. Kasus Gagal Nyata: Gejala → Penyebab → Baris Kode

Foto: layar laptop ADVAN menampilkan Chrome (tab “Kotak Masuk”, “Home / X”, “GDGoC ITB 2026”, “Handbook STACK…”, “Line Graphs and Cur…”), URL `GDGoncampusitb.com/hackathon`, bezel “ADVAN”, deretan tombol `Esc @ # $ % 6 7 8 Prt Sc Backspace Insert`, dan grafik “Ice Creams Sold” (Y 10–50, X Mon–Sun, garis ungu piecewise, marker bulat biru, gridline putus-putus; nilai 10, 20, 15, 25, 50, 50, 30).

| Gejala pada keluaran nyata | Penyebab di kode | Bukti |
|---|---|---|
| Ringkasan memuat `CO`, `GD`, `Handbool ST`, `ADVAN`, `Esc`, `@`, `#`, `$`, `%`, `Prt Scr`, `Insert` | OCR seluruh frame; tidak ada scoping ROI; `looksLikeText` tidak punya kelas “chrome/keyboard/bezel” | [`read-board.ts:93-108`](../../app/src/lib/read-board.ts#L93-L108), [`scene.ts:19-24`](../../app/src/lib/vision/scene.ts#L19-L24), [`scene.ts:1005-1013`](../../app/src/lib/vision/scene.ts#L1005-L1013) |
| `GDGoncampunitb.comy/hackathon = 9,1` dan `the week = 7,6` menjadi label sumbu | `scaleOf` menerima angka apa pun berjarak ≤ `0.09 × diagonal` dari sumbu, tanpa konteks baris/URL | [`scene.ts:93`](../../app/src/lib/vision/scene.ts#L93), [`scene.ts:124-140`](../../app/src/lib/vision/scene.ts#L124-L140), [`scene.ts:758-759`](../../app/src/lib/vision/scene.ts#L758-L759) |
| Tick `1` dan `-1` muncul tanpa dasar | `unreadMarks` menebak dari bentuk goresan; `fixScales` mengisi slot kosong; tebakan diberi `SURE` | [`scene.ts:151-157`](../../app/src/lib/vision/scene.ts#L151-L157), [`scene.ts:400-412`](../../app/src/lib/vision/scene.ts#L400-L412), [`read-board.ts:122-131`](../../app/src/lib/read-board.ts#L122-L131) |
| Badge angka sumbu Y bertumpuk | Setiap kotak tick digelembungkan ke median lebar/tinggi sekelasnya (foto layar miring = skala berbeda per baris), tanpa dedup atau pass anti-tumpuk; `RabaCanvas` hanya men-de-overlap badge *mark*, bukan tick | [`scene.ts:419-430`](../../app/src/lib/vision/scene.ts#L419-L430), [`RabaCanvas.tsx:102-107`](../../app/src/ui/RabaCanvas.tsx#L102-L107), [`RabaCanvas.tsx:109-127`](../../app/src/ui/RabaCanvas.tsx#L109-L127) |
| `Mon` ditempel di kurva sebagai titik `P#` | `onScale` hanya berisi angka, jadi label kategori pendek (≤3 huruf) di dekat kurva (≤`6%` diagonal) menjadi titik dan di-snap ke kurva | [`scene.ts:664`](../../app/src/lib/vision/scene.ts#L664), [`scene.ts:734-739`](../../app/src/lib/vision/scene.ts#L734-L739), [`scene.ts:963-971`](../../app/src/lib/vision/scene.ts#L963-L971) |
| “Kurva puncak tunggal (parabola) — condong ke kanan…” padahal ada dip 20→15 dan dataran 50→50 | `trend` memakai ambang `4%` tinggi citra (≈24–32 px) sehingga satu langkah data bisa hilang; hanya `peak`/`valley` global yang dimodelkan; `classifyCurve` memilih templat dari dua kata arah; `analyzeGraph` hanya menganalisis `curves[0]` | [`scene.ts:870-875`](../../app/src/lib/vision/scene.ts#L870-L875), [`interpret.ts:55-116`](../../app/src/lib/vision/interpret.ts#L55-L116), [`interpret.ts:181-216`](../../app/src/lib/vision/interpret.ts#L181-L216) |

**Penting untuk diagnosis:** string *“condong ke kanan”* hanya dapat dihasilkan cabang dua-kata ([`interpret.ts:63-73`](../../app/src/lib/vision/interpret.ts#L63-L73)). Artinya `trendText` yang masuk persis `naik lalu turun`; dip 20→15 dan dataran 50→50 sudah hilang **sebelum** klasifikasi, di `trend()`. Cabang itu juga menamai “parabola” tanpa uji kuadratik sama sekali — tidak ada fitting, hanya dua kata arah.

---

## 2. Akar Masalah Struktural (5 Klaim, Semua Berbasis Baris Kode)

### 2.1 Pipeline tidak punya konsep “permukaan” dan “kanvas”

`readPhoto` memperkecil seluruh foto ke 1280 px lalu meng-OCR **seluruh** gambar ([`read-board.ts:92-104`](../../app/src/lib/read-board.ts#L92-L104)). Tidak ada crop, tidak ada deteksi layar/kertas, tidak ada pemisahan “isi kanvas” dan “chrome aplikasi”. `findInk` kemudian menerima `textRects` hasil OCR itu dan menghapus tinta di dalamnya ([`ink.ts:981-990`](../../app/src/lib/vision/ink.ts#L981-L990)), sehingga teks UI tidak hanya masuk ringkasan, tetapi juga **mengubah geometri** yang ditelusuri.

`boardArea` bukan penawar: ia mencari *satu* daerah berwarna seragam di tengah gambar, lalu convex hull-nya ([`ink.ts:56-139`](../../app/src/lib/vision/ink.ts#L56-L139)). Pada foto layar, “papan” adalah layar terang dan sekitarnya bezel gelap, sehingga hull dapat meliputi seluruh layar termasuk tab bar dan address bar. Pada foto papan tulis, mekanisme ini benar; pada layar, ia justru **memasukkan** chrome.

### 2.2 Tidak ada model tata bahasa grafik: sumbu dipilih dengan “yang paling panjang dan hampir bertemu”

Pemilihan sumbu hanya memasangkan setiap garis horizontal dengan setiap garis vertikal yang jaraknya `< 6%` diagonal, lalu mengambil skor `min(panjang)` terbesar ([`scene.ts:687-708`](../../app/src/lib/vision/scene.ts#L687-L708)). Tidak ada syarat: tegak lurus, berpotongan di dalam rentang, punya tick, atau linework lain berada di satu kuadran. Akibatnya garis bawah toolbar, pemisah tab, atau gridline yang lebih panjang dari sumbu asli dapat menang. `inGraph` lalu memakai kotak pembatas ujung sumbu + `5%` diagonal, dan **satu titik** yang masuk sudah cukup untuk mempertahankan seluruh stroke ([`scene.ts:818-829`](../../app/src/lib/vision/scene.ts#L818-L829)).

### 2.3 `looksLikeText` adalah filter bentuk, bukan filter makna

```ts
// scene.ts:19-24 (diringkas)
export function looksLikeText(t, width, height) {
  if (!trimmed || NON_LATIN_CJK.test(trimmed)) return false;
  return t.rect.h <= 0.2 * Math.min(width, height) &&
         t.rect.w <= t.rect.h * (chars + 2) * 1.5;
}
```

Fungsi ini tidak tahu di mana teks berada, seberapa besar relatif terhadap tick, atau apakah teks itu bagian dari baris URL. Karena itu `Esc` (3 huruf, kotak wajar) dan `GDGoncampunitb.comy/hackathon` (panjang, tapi tetap lolos karena `chars` masuk perhitungan) sama-sama dianggap tulisan papan.

### 2.4 Skala sumbu dibangun dari kedekatan, bukan dari slot

`scaleOf` menyaring `NUMBER` dalam pita `± reach` lalu memilih baris dengan selisih `across` terbesar ([`scene.ts:124-140`](../../app/src/lib/vision/scene.ts#L124-L140)). Tidak ada uji: apakah angka itu bagian dari kalimat, apakah langkahnya konsisten, apakah urutannya monoton, atau apakah tingginya sekelas dengan tick lain. `9,1` dari URL lolos karena `NUMBER` menerima desimal koma ([`scene.ts:90`](../../app/src/lib/vision/scene.ts#L90)) dan letaknya kebetulan di dekat sumbu Y.

Yang memperburuk: ketika angka tidak terbaca, pipeline **mengarang**. `unreadMarks` mengembalikan `guess` untuk goresan tegak ([`scene.ts:400-412`](../../app/src/lib/vision/scene.ts#L400-L412)), lalu [`read-board.ts:129`](../../app/src/lib/read-board.ts#L129) menambahkan tebakan itu dengan `confidence: SURE`. Sebuah tebakan berubah menjadi fakta berkeyakinan tinggi, lalu dipakai `fitAxisScale` dan `formatCoordinate`.

### 2.5 Kurva diperlakukan sebagai satu objek halus, bukan deret segmen

`smoothPolyline` Chaikin 2 iterasi + decimasi ke 40 titik ([`interpret.ts:10-32`](../../app/src/lib/vision/interpret.ts#L10-L32)) memang membuat gambar enak dilihat, tetapi membuang sudut piecewise. Setelah itu `trend()` hanya menghasilkan kata arah dengan ambang absolut `h * 0.04` ([`scene.ts:870`](../../app/src/lib/vision/scene.ts#L870)). Ambang ini terikat pada **tinggi foto**, bukan tinggi plot atau rentang data: pada foto layar yang plotnya hanya ~250 px dari 800 px, satu langkah 5 satuan (12,5% rentang 10–50) ≈ 31 px, tepat di bawah ambang 32 px. Perubahan itu hilang, dan `peak` tetap ditandai karena `trendText.includes("naik lalu turun")` ([`scene.ts:873`](../../app/src/lib/vision/scene.ts#L873)) — pencocokan substring, bukan model puncak.

`classifyCurve` lalu memilih nama bentuk dari jumlah kata, bukan dari geometri ([`interpret.ts:55-116`](../../app/src/lib/vision/interpret.ts#L55-L116)). Untuk grafik garis dengan 7 vertex, keluaran yang benar seharusnya berupa **tabel 7 nilai + 6 ruas**, bukan nama bangun.

### 2.6 Warna dibuang tepat pada kasus yang paling membutuhkannya

`toGray` merata-ratakan RGB menjadi satu kanal ([`ink.ts:28-50`](../../app/src/lib/vision/ink.ts#L28-L50)). Pada grafik layar, pembeda terkuat antara seri dan gridline adalah **warna**: garis seri ungu, gridline abu netral, marker biru. Tanpa kanal warna, gridline dan seri sama-sama “tinta”, dan satu-satunya pembeda yang tersisa adalah kontras/ketebalan ([`ink.ts:1073-1086`](../../app/src/lib/vision/ink.ts#L1073-L1086)). Ini bukan kemewahan: tanpa warna, Stage 3 tidak bisa memisahkan seri dari grid dengan andal.

---

## 3. Stage 1 — Isolasi Permukaan Tulis & Kanvas Grafik

**Tujuan:** menghasilkan dua kotak sebelum OCR dan sebelum tracing: `surface` (layar/kertas/papan) dan `canvas` (area plot grafik). Semua tahap berikutnya bekerja di dalamnya. **Tanpa ML, tanpa native baru, target < 5 ms pada 480 px.**

### 3.1 Berkas baru: `app/src/lib/vision/surface.ts` (±180 LOC)

```ts
export type SurfaceKind = "paper" | "screen" | "whiteboard" | "unknown";

export type Surface = {
  rect: Rect;              // piksel ruang-ink (sisi 800)
  quad: Point[] | null;    // 4 sudut bila bingkai persegi ditemukan
  kind: SurfaceKind;
  confidence: number;      // 0..1
  evidence: {
    border: number;        // tutupan segmen panjang di keliling
    flatness: number;      // 1 - variansi lokal ternormalisasi
    lineDensity: number;   // piksel tinta / luas
    chromeDensity: number; // blok teks kecil / luas
    containment: number;   // bagian linework di dalam kotak
  };
};

export function findSurface(gray: Gray): Surface;
export function scopeTexts(texts: Text[], surface: Surface): ScopedText[];
```

### 3.2 Algoritma

1. **Downsample** `gray` (800 px) ke `SURFACE_SIDE = 480` dengan box filter yang sudah ada (rata-rata blok, bukan sampling titik). Biaya ±230 ribu piksel.
2. **Peta tepi & kerataan.** `grad = |dx| + |dy|`; `flat` = variansi 5×5 di bawah ambang. Layar dan kertas sama-sama “rata”; keyboard dan teks padat tidak.
3. **Segmen panjang** dari `straightLines` yang sudah ada ([`ink.ts:374-439`](../../app/src/lib/vision/ink.ts#L374-L439)), disaring `≥ 8%` sisi pendek.
4. **Kandidat persegi** dari pasangan horizontal × vertikal dengan jarak `≥ 18%` sisi pendek; simpan maksimum 24 kandidat terbesar. Ini menangkap: bezel laptop, jendela Chrome, kartu grafik, kertas di meja.
5. **Skor tiap kandidat** (0..1):

| Komponen | Definisi | Alasan |
|---|---|---|
| `border` | fraksi keliling yang tertutup segmen/tepi dalam 2 px | bingkai layar/jendela nyata; kartu grafik sering tanpa bingkai, jadi bukan syarat mutlak |
| `flatness` | `1 - clamp(mean variansi dalam / τ)` | layar/kertas rata; keyboard bertekstur |
| `lineDensity` | piksel tinta / luas, ideal 0,005–0,12 | kanvas grafik punya linework jarang dan panjang |
| `chromeDensity` | blok gradien kecil (tinggi ≤ 3,5% sisi) / luas | tab bar, URL bar, keyboard = blok kecil padat |
| `containment` | fraksi panjang linework di dalam kotak | mencegah kotak yang memotong grafik |

`score = 0.30·border + 0.20·flatness + 0.20·densityFit + 0.20·(1 − chrome) + 0.10·containment`.

6. **Pilih kandidat terdalam** (paling dalam sarang) dengan `score ≥ 0.62` dan luas `≥ 12%` frame. Jika tidak ada, jatuh ke **fallback**: kotak pembatas gugus 3×3 tile dengan kepadatan linework tertinggi, `kind = "unknown"`, `confidence = 0.3`. **Jangan pernah gagal keras** — Stage 2 masih punya gerbang teks.
7. **Klasifikasi jenis permukaan** dari statistik dalam kotak: `screen` bila rasio terang/gelap tinggi dan tepi luar gelap seragam (bezel), `paper` bila distribusi luminansi lebar dan saturasi rendah, `whiteboard` bila sangat rata dan terang. Jenis ini hanya mengubah ambang, bukan keputusan struktural.
8. **Normalisasi polaritas & latar** diteruskan ke `inkMask`: `inkMask(gray, contrast, surface)` memakai seed `inside` dari `surface.rect`, sehingga estimasi latar tidak lagi mengambil bezel/meja. `boardArea` tetap ada untuk kasus papan-di-dinding; surface menjadi *prior*, bukan pengganti.

### 3.3 Biaya dan fallback

| Tahap | Biaya perkiraan (JS, 480²) | Catatan |
|---|---|---|
| downsample + gradien + flatness | 2–3 ms | tiga pass linier, `Uint8Array`/`Float32Array` |
| `straightLines` di 480 | 1–2 ms | sudah ada, dipakai ulang |
| skoring ≤ 24 kandidat | < 1 ms | hanya sampling keliling + integral image untuk densitas |
| **total** | **±4–6 ms** | dibanding OCR ±1.000 ms, tidak terasa |

Jika `surface.confidence < 0.45`, **jangan crop OCR**. Scoping tetap dilakukan di Stage 2 berbasis peran teks; ROI hanya mengoptimalkan, bukan menyelamatkan.

### 3.4 Mengapa tidak perspective-warp

`fitAxisScale` sudah memetakan nilai terhadap **proyeksi sepanjang sumbu** ([`scene.ts:436-458`](../../app/src/lib/vision/scene.ts#L436-L458)) dan `AxisScale.ticks` memakai interpolasi piecewise ([`board.ts:16-33`](../../app/src/lib/board.ts#L16-L33)). Foreshortening sepanjang sumbu sudah terserap oleh regresi; warp hanya akan meresampling ulang digit kecil dan menambah blur. Untuk grafik, **proyeksi cukup**; warp baru relevan untuk geometri 2D (sudut, panjang sisi) dan itu pekerjaan terpisah.

---

## 4. Stage 2 — OCR Berkonteks & Gerbang Semantik Spasial

**Tujuan:** setiap kotak teks mendapat *peran* atau *dibuang*, dengan alasan yang bisa diaudit. Ini memperbaiki gejala 1 dan 2 tanpa menyentuh geometri kurva.

### 4.1 Berkas baru: `app/src/lib/vision/grammar.ts` (±320 LOC)

```ts
export type TextRole =
  | "xTick" | "yTick" | "xName" | "yName"
  | "title" | "seriesLabel" | "pointLabel" | "legend" | "unit" | "annotation";

export type ScopedText = Text & {
  role?: TextRole;
  slot?: number;      // indeks slot-x untuk kategori/angka
  kept: boolean;
  why: string;        // "url-row" | "keyboard-cluster" | "too-far-from-axis" | ...
};

export type AxisGrammar = {
  line: Segment;            // posisi sumbu di ruang-ink
  ticks: { pos: number; value: number; label: string }[];
  name?: string;            // "Hari", "Jumlah es krim"
  unit?: string;
  confidence: number;
};

export type ChartGrammar = {
  surface: Surface;
  plot: Rect;
  axes: { x: AxisGrammar; y: AxisGrammar } | null;
  xSlots: { pos: number; label: string; value?: number }[];
  yTicks: { pos: number; value: number; label: string; source: "ocr" | "grid" }[];
  confidence: number;
};

export function readGrammar(ink: Ink, texts: Text[], surface: Surface): ChartGrammar;
```

### 4.2 Urutan gerbang (setiap gerbang punya nama alasan)

1. **Kelompokkan baris dulu.** Toleransi baris `0.45 × tinggi teks` (bukan `0.5` seperti `readingOrder` sekarang, [`scene.ts:648-661`](../../app/src/lib/vision/scene.ts#L648-L661)). Baris adalah unit veto yang jauh lebih kuat daripada token.
2. **Veto baris URL/UI.** Buang seluruh baris bila: lebar total `> 30%` lebar kanvas **dan** memuat ≥ 2 dari {`.`, `/`, `:`, `www`, `http`, `=`, `_`} **atau** cocok pola host/URL. Ini membunuh `GDGoncampunitb.comy/hackathon = 9,1` sebagai satu kesatuan, termasuk angka `9,1` yang menempel padanya.
3. **Veto klaster keyboard.** ≥ 6 kotak di 40% bawah, pitch-x dan pitch-y Coefficient of Variation `< 0.2`, median tinggi `< 3%` sisi → kelas `keyboard-cluster`. Ini membunuh `Esc @ # $ % 6 7 8 Prt Sc Backspace Insert` sekaligus, tanpa perlu membaca satu per satu.
4. **Veto klaster tab bar.** ≥ 3 kotak di 12% atas, lebar hampir sama, tinggi sama → `tab-bar`.
5. **Veto token mengambang.** Kotak di luar `plot`, jarak ke tinta terdekat `> 2.5 × tinggi`, dan tidak menempel sumbu → `floating-ui` (teks URL di atas halaman putih, logo bezel).
6. **Gerbang tinggi relatif.** Setelah tick terbaca, `H_t` = median tinggi tick. Terima: tick `0.85–1.2 × H_t`, judul `1.6–3.5 ×`, label titik `0.9–2.0 ×`; buang `< 0.7 ×` atau `> 4 ×` sebagai chrome.
7. **Gerbang keterikatan tinta.** Teks non-tick harus berada `≤ 2 × tinggi` dari komponen tinta (di dalam kotak, atau menempel kurva/sumbu). Chrome yang melayang di area kosong gugur.

### 4.3 Pemilihan sumbu berbasis bukti (menggantikan `scene.ts:687-708`)

Skor pasangan `(h, v)` = jumlah terbobot dari:
- **tegak lurus** `|cos θ| < 0.12`;
- **berpotongan di dalam** kedua rentang, bukan di ujung;
- **dukungan tick**: jumlah kotak teks di kedua sisi garis dengan tinggi sekelas;
- **kontainer kuadran**: `≥ 60%` linework non-sumbu berada di satu sisi kedua sumbu (ini pembeda kuat terhadap garis bawah toolbar, yang linework-nya menyebar dua sisi);
- **ekstensi**: sumbu biasanya melewati tick terakhir dan/atau berujung panah;
- **penalti chrome**: berada di luar `surface`, atau tick-nya berada di baris yang diveto.

Kembalikan `confidence`. Bila `< 0.55`: **jangan kalibrasi**. Lebih baik berkata “grafik tanpa skala terbaca” daripada memetakan nilai ke sumbu yang salah.

### 4.4 Penerimaan tick (menggantikan `scaleOf`)

Sebuah kotak diterima sebagai tick sumbu A hanya bila **semua** benar:

| Uji | Ambang | Yang dibunuh |
|---|---|---|
| numerik / satuan | `NUMBER` atau `NUMBER + unit` | teks naratif |
| jarak tegak lurus | `0.2–2.2 × H_t` (bukan `0.09 × diagonal`) | angka jauh di paragraf |
| pita baris | `≤ 0.5 × H_t` dari baris dominan | angka di baris lain |
| tinggi | dalam `±25%` median | digit raksasa/kecil |
| monoton | nilai tidak melompati tetangga lebih dari 1 langkah | `9,1` di skala 10–50 |
| residu langkah | `≤ 35%` median langkah | `9,1` (residu 0,9 dari langkah 10 = 91%) |
| konteks | bukan bagian baris yang diveto | `= 9,1` milik URL |

**Pemulihan berbasis grid, bukan tebakan.** Gridline horizontal yang netral dan teratur memberi *slot posisi*; OCR memberi *label*. Gabungkan keduanya dengan regresi robust (Theil–Sen sudah ada di [`scene.ts:460-474`](../../app/src/lib/vision/scene.ts#L460-L474)); tick yang gagal di-OCR tetapi punya gridline di posisi prediktif boleh diisi dengan `source: "grid"`. Ini menggantikan `unreadMarks`/`guess` untuk grafik: sumber kebenaran adalah garis grid yang benar-benar ada, bukan bentuk goresan.

### 4.5 Slot kategori (memperbaiki `Mon` di kurva)

Model baru: **`xSlots` bukan hanya angka**. Semua teks pendek (≤ 3 karakter, huruf/digit) yang berada di pita `≤ 2.2 × H_t` **di bawah** sumbu X dan berjarak seragam menjadi slot kategori: `Mon, Tue, Wed, …` dengan `pos` hasil proyeksi. Setelah itu:
- slot masuk `onScale` (sehingga tidak pernah menjadi titik);
- label slot dipakai di tabel data dan narasi;
- `xRange` menjadi “Senin sampai Minggu”, bukan kosong.

Penggabungan label yang salah baca (`fri` → `Fri`) dilakukan dengan **konsistensi slot**: jarak edit ≤ 1 terhadap pola label lain + posisi slot, bukan kamus. Bila ragu, tampilkan apa adanya dan tandai `uncertain`.

### 4.6 Router mode (agar perbaikan ini tidak merusak mode lain)

| Mode | Bukti pemicu | Kebijakan teks |
|---|---|---|
| `chart` | pasangan sumbu + ≥ 1 seri | peran ketat seperti di atas |
| `geometry` | ≥ 1 bentuk tertutup bernama + anotasi dimensi | teks dalam/dekat bentuk, `MEASUREMENT_RE`; tanpa tick |
| `flowchart` | ≥ 2 kotak + panah | teks di dalam kotak + label di tengah panah |
| `formula` / `mathNotes` | kepadatan `FORMULA_RE` tinggi, sedikit garis panjang | semua token matematis di dalam surface; tanpa tick; urutan baca per baris |
| `unknown` | tidak ada bukti kuat | konservatif: `confidence ≥ 0.7`, menempel tinta, tanpa klaim struktur |

Router ini yang membuat Stage 2 aman untuk papan tulis biasa: pada `formula`, tidak ada `scaleOf` yang bisa mengarang tick.

### 4.7 Perubahan tanda tangan yang dibutuhkan

- `findInk(gray, rects)` → `findInk(gray, rects, surface?)` ([`ink.ts:981`](../../app/src/lib/vision/ink.ts#L981)).
- `buildBoard(ink, texts, vlmHints?)` → `buildBoard(ink, texts, vlmHints?, grammar?)` ([`scene.ts:679`](../../app/src/lib/vision/scene.ts#L679)); `applyVlmRefinement` meneruskan `grammar` ([`scene.ts:1225`](../../app/src/lib/vision/scene.ts#L1225)).
- `inGraph` memakai `grammar.plot` + margin `2%`, bukan kotak ujung sumbu + `5%` diagonal, dan **memotong** stroke per titik, bukan `points.some(...)` ([`scene.ts:818-829`](../../app/src/lib/vision/scene.ts#L818-L829)).
- `looksLikeText(t, w, h)` → `looksLikeText(t, w, h, ctx)` dengan `ctx = { surface, heightRatio, rowVeto }`.

---

## 5. Stage 3 — Ekstraksi Piecewise-Linear & Marker-Aware

**Tujuan:** mengubah kanvas menjadi **deret vertex + ruas + tabel**, bukan satu “bentuk”. Ini inti perbaikan gejala 3.

### 5.1 Kanal warna (kecil, dampak besar)

Tambahkan `toColor(rgba, w, h, CLASSIFY_SIDE = 480)` yang mengembalikan `{ h, s, v }` per piksel (atau RGB terkuantisasi). Dipakai **hanya untuk klasifikasi**, bukan geometri:
- `neutral` bila `s < 0.18` → sumbu, gridline, teks, bezel;
- **seri** = klaster kromatik dengan total panjang stroke terbesar;
- **marker** = klaster kromatik kedua dengan komponen kompak dan bulat;
- jika hanya ada satu klaster kromatik, seri = klaster itu dan marker dideteksi geometris.

Biaya memori: 480² × 3 byte ≈ 0,7 MB. Tidak ada dependensi baru. Ini yang membuat gridline putus-putus dapat diabaikan secara pasti, bukan lewat ambang kontras.

### 5.2 Berkas baru: `app/src/lib/vision/series.ts` (±380 LOC)

```ts
export type SeriesPoint = {
  id: string; label: string;
  x: number; y: number;          // 0-1000
  slot?: number;                 // indeks xSlots
  value?: number;                // dari kalibrasi Y
  role: "start" | "vertex" | "end" | "peak" | "valley" | "plateau";
};

export type SeriesLeg = {
  from: string; to: string;
  kind: "naik" | "turun" | "datar";
  deltaValue?: number;
  text: string;                  // "naik 10 → 20"
};

export type BoardSeries = {
  id: string; label?: string; color?: string;
  points: SeriesPoint[];
  legs: SeriesLeg[];
  table: { x: string; y?: string }[];
  monotone: boolean;
};

export function findSeries(ink: Ink, grammar: ChartGrammar, color?: ColorPlanes): BoardSeries[];
```

### 5.3 Vertex: RDP + marker, bukan smoothing

1. **Buang** sumbu, gridline (kelas netral), tick, dan kotak teks yang diterima dari mask. Sisakan linework seri.
2. **RDP** (Ramer–Douglas–Peucker) pada polyline seri dengan `ε = 0.008 × diagonal`. RDP deterministik, O(n log n), dan menghasilkan segmen lurus apa adanya — termasuk dataran (ruas dengan kemiringan ≈ 0).
3. **Vertex marker** (bila ada): komponen dengan luas `a`, bbox hampir persegi, fill ratio `≥ 0.7`, diameter 4–14 px (pada 800), jarak ke skeleton seri `< 2 px`, warna = klaster marker. **Bukan** digit `0`/`o` karena tidak berada di dalam kotak teks dan tidak berlubang.
4. **Gabungkan** vertex RDP dengan marker: marker menang bila jaraknya `< 0.5 × pitch`; RDP mengisi vertex tanpa marker.
5. **Snap X ke slot** bila `|x − slotX| < 0.45 × pitch`. **Jangan snap Y** — Y adalah data; snapping ke gridline akan mengubah 15 menjadi 20.

### 5.4 Ruas: ambang per-ruas, bukan per-foto

`dy = y_to − y_from` (koordinat citra, Y ke bawah). Klasifikasi:
- `datar` bila `|dy| ≤ max(2 px, 0.01 × tinggi plot)`;
- `naik` bila `dy < −ambang`; `turun` bila `dy > +ambang`.

Dengan `tinggi plot ≈ 250–500 px`, ambangnya 2,5–5 px — **6–12× lebih halus** daripada `4% × 800 = 32 px` hari ini. Hysteresis: setelah arah terbentuk, perubahan lawan harus melebihi `2 ×` ambang untuk memulai ruas baru, sehingga jitter 1 px tidak menghasilkan “naik-turun-naik”.

### 5.5 Interpretasi: ucapkan tabel dulu, bentuk kemudian

Untuk kasus nyata, keluaran yang benar:

```text
Grafik garis. Sumbu X: hari, Senin sampai Minggu. Sumbu Y: 10 sampai 50.
Tujuh titik: Senin 10, Selasa 20, Rabu 15, Kamis 25, Jumat 50, Sabtu 50, Minggu 30.
Pola: naik ke 20, turun ke 15, naik ke 25, naik ke 50, mendatar di 50, turun ke 30.
Puncak 50 di Jumat dan Sabtu. Titik terendah 10 di Senin.
```

Aturan:
- **Tabel lebih dulu**, karena itu yang bisa diverifikasi dan dihafal; nama bentuk belakangan.
- Nama bentuk hanya dipakai bila bukti mendukung: “parabola” **hanya** bila regresi kuadratik pada ≥ 5 vertex memberi `R² ≥ 0.98` dan residual `< 3%` rentang Y; jika tidak, sebut “naik-turun” / “naik-turun dengan dataran”.
- `BoardAnalysis.segments` diisi `SeriesLeg` terstruktur (bukan kalimat jadi), supaya `RabaCanvas` bisa menelusuri **satu ruas per swipe** dan TalkBack mengumumkan `naik 10 ke 20` saat jari melewati ruas itu.
- `BoardAnalysisPoint.role` diambil dari ruas yang memuat titik (`flat` untuk dataran), bukan dari estimasi kemiringan lokal ([`interpret.ts:130-170`](../../app/src/lib/vision/interpret.ts#L130-L170)).

### 5.6 Perluasan tipe `board.ts`

```ts
export type BoardAnalysis = {
  // ...field lama dipertahankan untuk kompatibilitas...
  series?: BoardSeries[];
  table?: { x: string; y?: string }[];
  confidence: number;          // 0..1, dari grammar + bukti seri
};
export type Board = {
  // ...
  series?: BoardSeries[];
  surface?: { kind: SurfaceKind; confidence: number };
};
```

`BoardAnalysis.confidence` dipakai untuk memilih bahasa: `< 0.6` → “Saya membaca grafik, tetapi skalanya belum yakin”; `≥ 0.85` → sebut nilai. Ini menggantikan kebiasaan menyebut “parabola” dengan yakin tanpa bukti.

---

## 6. Stage 4 — Harness Benchmark Sintetis & Fixture

**Kondisi sekarang:** semua uji vision adalah gambar sintetis 400×300 yang digambar titik, tanpa teks, tanpa warna, tanpa chrome, dan memanggil `findInk(gray, [])` ([`vision.test.ts:7-44`](../../app/src/lib/vision/vision.test.ts#L7-L44)). Tidak ada uji `readPhoto`, tidak ada fixture foto nyata, tidak ada metrik. Rencana teknis sudah meminta **“20 foto berlabel per kategori”** ([`technical-plan.md:130`](../../docs/technical-plan.md#L130)); itu belum ada.

### 6.1 DSL scene + renderer (`app/src/lib/vision/fixtures/scene.ts`, ±350 LOC)

```ts
type Scene = {
  width: number; height: number;
  layers: (
    | { kind: "surface"; rect: Rect; tone: number; bezel?: number }
    | { kind: "chrome"; tabs?: number; url?: string; keyboard?: boolean }
    | { kind: "chart"; plot: Rect; xs: string[]; ys: number[];
        seriesColor?: [number, number, number]; markers?: boolean;
        grid?: "none" | "solid" | "dashed"; yRange: [number, number] }
    | { kind: "text"; text: string; at: Point; size: number; color?: number }
    | { kind: "moire"; amp: number; period: number }
    | { kind: "glare"; at: Point; radius: number }
    | { kind: "blur"; radius: number }
    | { kind: "skew"; k: number }
  )[];
};

export function renderScene(s: Scene): ImageBuffer;   // RGBA, murni TS
export function ocrFromScene(s: Scene, seed: number): OcrDetection[]; // simulasi OCR
```

- Font bitmap 5×7 tertanam (A–Z, a–z, 0–9, `. / : = # @ $ %`), ±1,5 KB — cukup untuk tab, URL, tick, judul, keyboard.
- `ocrFromScene` mensimulasikan kesalahan nyata: 10–20% token hilang, digit tertukar menurut `DIGIT_CONFUSIONS` ([`scene.ts:96-107`](../../app/src/lib/vision/scene.ts#L96-L107)), dua token berdekatan digabung, dan **token URL palsu** ditambahkan. Inilah yang menguji gerbang Stage 2 tanpa model native.
- RNG LCG ber-seed (pola sama dengan helper `board()` sekarang) → keluaran identik antar-run, tanpa jaringan.

### 6.2 Fixture wajib

| Fixture | Isi | Asersi kunci |
|---|---|---|
| `laptop-line-chart` | kasus nyata: 7 titik, ungu, marker biru, grid putus-putus, 5 tab, URL, keyboard, bezel, moiré ringan | 7 vertex nilai `[10,20,15,25,50,50,30]`; `xSlots = Mon..Sun`; **0** token chrome; **0** tick `1`/`-1`; ada ruas `datar`; ada ruas `turun` 20→15 |
| `paper-parabola` | regresi kasus lama | tetap “dua sumbu, satu kurva”, `P1..P3` utuh |
| `whiteboard-3d` | kubus + anotasi | mode `geometry`, tanpa tick karangan |
| `flowchart` | 4 kotak + panah | urutan langkah benar |
| `formula-notes` | `y = 2x + 3`, `v = s/t` | mode `formula`, tanpa `scaleOf` |
| `dark-screen` | latar gelap, seri terang | polaritas benar |
| `glare-band` | glare melintang sumbu Y | tick tetap terbaca |
| `clipped-right` | sumbu X terpotong di Minggu | `xSlots` 6 + `uncertain`, tanpa nilai palsu |
| `two-series` | dua garis + legenda | dua `BoardSeries`, legenda → `seriesLabel` |
| `bar-chart` | 5 batang | mode `chart` dengan `bar`, bukan kurva |

### 6.3 Metrik (`fixtures/bench.ts`, ±200 LOC)

| Metrik | Definisi | Ambang lulus |
|---|---|---|
| `surfaceIoU` | IoU kotak prediksi vs ground truth | ≥ 0,80 |
| `chromeLeak` | token chrome yang lolos / total token lolos | **0** |
| `tickPrecision` / `tickRecall` | tick benar / semua tick diprediksi | ≥ 0,98 / ≥ 0,90 |
| `vertexF1` | vertex cocok bila jarak `< 1%` diagonal dan nilai `±0,5` satuan | ≥ 0,95 |
| `legKindAccuracy` | `naik`/`turun`/`datar` per ruas | ≥ 0,95 |
| `tableExact` | seluruh pasangan x→y benar | ≥ 0,90 |
| `latency p50/p95` | dari `timings` yang sudah dikembalikan `readPhoto` ([`read-board.ts:20-28`](../../app/src/lib/read-board.ts#L20-L28)) | p95 ≤ 1.500 ms di perangkat |

### 6.4 Golden, ablasi, dan CI

- **Golden JSON** `Board` (kunci terurut) di `fixtures/golden/`; update hanya dengan `BUN_UPDATE_GOLDEN=1` dan diff yang ditinjau.
- **Ablasi**: `ROI=off`, `COLOR=off`, `GRAMMAR=off`, `GRID=off` lewat env, untuk membuktikan kontribusi tiap stage. Tanpa ablasi, benchmark hanya dekorasi.
- **Skrip**: `"bench": "bun run src/lib/vision/fixtures/bench.ts"` (penambahan `package.json` dilakukan di langkah implementasi, bukan di dokumen ini).
- **Gerbang CI**: `bun test src` tetap 132+ lulus; `bench` gagal bila `chromeLeak > 0` atau `vertexF1` turun `> 2` poin dari golden.
- **Foto nyata**: 3–5 JPEG terkompresi (layar laptop, grafik kertas, papan tulis) di `docs/research/fixtures/` — **bukan** di `app/`, agar tidak ikut bundel. Uji memakai `jpeg-js` yang sudah menjadi dependensi ([`read-board.ts:6`](../../app/src/lib/read-board.ts#L6)); asersi struktural (jumlah vertex, tidak ada token chrome), bukan kecocokan teks piksel-per-piksel. Strip EXIF sebelum commit.

---

## 7. Verdict VLM On-Device

### 7.1 Status dukungan: **didukung**, bukan spekulasi

| Fakta | Sumber primer |
|---|---|
| `LFM2_5_VL_450M` terdaftar untuk XNNPACK, Vulkan, dan MLX; `modalities: ["image"]` | [`models.ts:2215-2249`](../../app/node_modules/react-native-executorch/src/models.ts#L2215-L2249) |
| API chat multimodal menerima `ImageBuffer` dan melakukan preprocessing gambar otomatis | [LLM Chat & Generation](https://docs.swmansion.com/react-native-executorch/docs/extensions/llm-chat-and-generation) |
| Model multimodal ada di daftar model resmi 0.11.x | [Supported Models](https://docs.swmansion.com/react-native-executorch/docs/fundamentals/supported-models) |
| Alokasi model ada di native heap dan **wajib** `dispose()` eksplisit | [Models & Tensors](https://docs.swmansion.com/react-native-executorch/docs/core-and-advanced/models-and-tensors) |
| API level rendah `createLLMRunner(..., modalities)` + tensor f32 `[1,3,H,W]` | [`llmRunner.ts:177-207`](../../app/node_modules/react-native-executorch/src/extensions/llm/llmRunner.ts#L177-L207), [`llmMultimodalRunner.ts:30-80`](../../app/node_modules/react-native-executorch/src/extensions/llm/runners/llmMultimodalRunner.ts#L30-L80) |

Jadi jawaban atas “apakah didukung?” adalah **ya**. Pertanyaan yang benar adalah “apakah layak untuk membaca grafik ini, di HP ini, dalam waktu yang dibutuhkan raba?”

### 7.2 Tiga penghalang yang menentukan

**(a) Input dikunci 512×512 letterbox.** Konfigurasi preprocessor model ini: `targetShape: [1, 3, 512, 512]`, `resizeMode: "letterbox"`, `normalize {alpha: 1, beta: 0}` ([`models.ts:2204-2214`](../../app/node_modules/react-native-executorch/src/models.ts#L2204-L2214)). Pada foto layar penuh, kartu grafik mungkin hanya menempati 40%×45% frame → di input model menjadi ±205×230 px. Tujuh vertex masih terbaca sebagai *bentuk*; label tick setinggi ±14 px di foto menjadi ±5–6 px — **tidak terbaca oleh model mana pun**. Konsekuensinya: VLM tidak boleh menjadi sumber angka/label, dan jika dipakai harus menerima **crop kanvas** dari Stage 1, bukan foto utuh.

**(b) Backend yang tersedia hanya CPU.** [`package.json:53-60`](../../app/package.json#L53-L60) mengunci `backends: ["xnnpack"]`; [`rne-build-config.json:1-8`](../../app/node_modules/react-native-executorch/rne-build-config.json#L1-L8) menegaskan `enableVulkan: false`. Menambah Vulkan berarti dev build baru dan APK lebih besar ([Native Libraries](https://docs.swmansion.com/react-native-executorch/docs/core-and-advanced/native-libraries) memuat tabel backend × arsitektur), fingerprint OTA berubah, dan performa di Mali-G615 belum terukur **[belum terverifikasi]**.

**(c) Ukuran & latensi.** LFM2-VL-450M memiliki **450.822.656 parameter**, bobot BF16 **901.692.416 byte** (±902 MB) menurut metadata Hugging Face ([kartu model](https://huggingface.co/LiquidAI/LFM2-VL-450M)). Ekspor `8da4w` ≈ 0,55 byte/parameter → **±250 MB** bobot, ditambah vision encoder, workspace XNNPACK, tokenizer, dan KV cache; total realistis **±300–500 MB native** **[belum terverifikasi, perlu `dumpsys meminfo`]**.

Decode dibatasi bandwidth baca bobot: ±225 MB per token. Pada 4×A78 dengan bandwidth efektif 2–5 GB/s, batas atas teoretis 9–22 token/s; dengan overhead XNNPACK dan aktivasi, realistis **3–8 token/s**. Prefill gambar 512² (encoder + ±256 visual token) menambah **1–3 s**. Untuk JSON 120 token: **15–40 s** **[estimasi, bukan benchmark]**.

Arsip app ini konsisten dengan estimasi itu: konfigurasi terakhir memakai `VLM_SIDE = 256`, `maxNewTokens: 160`, `prefillLen: 128`, dan timeout 20 s (`0274c00`), lalu seluruh pipeline dihapus (`c059217`) **[bukti arsip]**. Timeout 20 s menunjukkan jalur ini dianggap tidak mungkin selesai cepat; bila 160 token memang tidak selesai dalam 20 s, batas atasnya **< 8 token/s**.

### 7.3 UX untuk pengguna tunanetra: mengapa VLM tidak boleh di jalur baca

Produk ini berjanji **“read once, then explore”**, dan eksplorasi tidak boleh memakai AI ([`technical-plan.md:10`](../../docs/technical-plan.md#L10)). Raba membutuhkan jangkar pertama dalam **±1–1,5 s**; OCR saat ini berada di kisaran 1 detik **[belum terverifikasi di LJ8k; lihat `timings`]**. VLM 15–40 s berarti:
- pengguna menunggu puluhan detik dengan kamera terangkat (kelelahan lengan, gerakan → foto basi);
- CPU/termal dipakai bersama preview kamera dan OCR → frame drop, ponsel panas, baterai turun;
- 300–500 MB native yang tidak dikelola GC dapat membuat Android LMK membunuh proses **di tengah eksplorasi** — kegagalan yang jauh lebih buruk daripada tidak ada AI.

### 7.4 Pembagian kerja yang direkomendasikan

| Tugas | Pemilik | Alasan |
|---|---|---|
| Geometri garis, posisi vertex, nilai tick | **CV deterministik** | presisi piksel, < 5 ms, dapat diuji |
| Membaca label/tick | **PP-OCRv6 + gerbang konteks** | sudah ada, ±1 s, akurat pada digit cetak |
| Memisahkan seri/grid/marker | **kanal warna 480 px** | pembeda terkuat, murah |
| Menyebut jenis grafik (garis/batang/scatter) | CV + bentuk + warna | cukup, dan dapat diverifikasi |
| Legenda, konteks sosial, “apa arti grafik ini” | **VLM (opt-in, async)** | butuh semantik, bukan presisi |
| Angka & label | **tidak pernah VLM** | 512² + 450M tidak dapat diandalkan untuk digit |

Jika VLM diaktifkan: kirim **crop kanvas** (bukan foto utuh), minta JSON pendek (`{chartType, seriesLabel, unit, summaryId}`), `maxNewTokens ≤ 96`, timeout 8–12 s, `dispose()` di `finally` (pola yang sudah ada di [`vlm.ts`](../../app/src/lib/vlm.ts)), dan **jangan pernah menimpa** geometri/angka hasil CV. Perluas kontrak `VisionEnhancer` dengan `photoRect`/`grammarSummary` agar enhancer tahu piksel mana yang relevan.

### 7.5 Apa yang akan mengubah verdict

1. **Vulkan aktif dan terukur** ≥ 10 token/s di Mali-G615 dengan puncak RAM ≤ 400 MB, pada 30 menit sesi (termal). Belum ada data; ini eksperimen, bukan asumsi.
2. **Model khusus parsing grafik** (±100M) dengan output skema tetap (vertex + nilai), bukan VLM umum. Ini lebih menjanjikan daripada 450M generatif.
3. **Inferensi server opt-in** (Opsi A yang sudah ada di dokumen sebelumnya) untuk pengguna dengan koneksi dan persetujuan.

### 7.6 Protokol pengukuran (30 menit, dapat diulang)

1. Build dev dengan `enableVulkan: true`; catat ukuran APK dan fingerprint OTA.
2. `adb shell dumpsys meminfo <pkg>` sebelum, saat model dimuat, dan setelah 20 inferensi.
3. Ukur: waktu muat, time-to-first-token, token/s, puncak RSS, suhu (`dumpsys thermalservice`), % baterai per 10 menit.
4. Ulangi dengan crop 512² dan dengan foto utuh; bandingkan akurasi angka (bukan hanya “terlihat benar”).
5. Kriteria lulus: TTFT ≤ 2 s, 96 token ≤ 12 s, puncak tambahan ≤ 450 MB, tidak ada LMK kill, suhu tidak melewati batas throttle.

---

## 8. Urutan Implementasi & Definition of Done

| # | Langkah | Berkas utama | LOC ± | Uji baru | Risiko |
|---|---|---|---|---|---|
| 1 | Harness: DSL, renderer, OCR simulator, fixture `laptop-line-chart`, metrik | `vision/fixtures/*` | 550 | `bench.test.ts` | rendah (kode uji) |
| 2 | Gerbang teks + veto baris/klaster + `ScopedText` | `vision/grammar.ts`, `scene.ts`, `read-board.ts` | 320 | 12–15 kasus | sedang (bisa membuang label sah) |
| 3 | Pemilihan sumbu berbasis bukti + penerimaan tick + slot kategori | `grammar.ts`, `scene.ts` | 220 | 10 kasus | sedang |
| 4 | Kanal warna + `findSeries` + RDP + ruas + tabel | `series.ts`, `ink.ts`, `interpret.ts`, `board.ts` | 420 | 10 kasus | sedang-tinggi |
| 5 | ROI permukaan + `inkMask(seed)` | `surface.ts`, `ink.ts` | 180 | 8 kasus | rendah (fallback aman) |
| 6 | Crop kanvas untuk enhancer + kontrak `photoRect` | `vlm.ts` | 60 | 3 kasus | rendah |

**Definition of Done untuk kasus foto laptop:**
- `chromeLeak = 0`: tidak ada `CO`, `GD`, `Esc`, `@`, `Prt Sc`, `ADVAN`, atau potongan URL di `summary`, `labels`, maupun `marks`.
- `xSlots = [Mon..Sun]`, `yTicks = [10,20,30,40,50]`; tidak ada `1`, `-1`, `9,1`, `7,6`.
- 7 vertex dengan nilai `[10,20,15,25,50,50,30]`; 6 ruas dengan jenis `naik, turun, naik, naik, datar, turun`.
- Narasi memuat “turun ke 15” dan “mendatar di 50”; tidak memuat kata “parabola”.
- `Mon` tidak menjadi titik; badge tick tidak bertumpuk (uji snapshot posisi).
- `bun test src` lulus; `bench` lulus ambang; p95 `readPhoto` ≤ 1,5 s di `TECNO_LJ8k`.

---

## 9. Yang Sengaja Tidak Dilakukan

| Usulan | Keputusan | Alasan |
|---|---|---|
| Perspective warp penuh sebelum OCR | **Tidak** | proyeksi sumbu sudah cukup; warp meresampling digit kecil |
| OCR kedua seluruh frame | **Tidak** | +1 s; gerbang teks lebih murah dan lebih tepat |
| Menghapus `unreadMarks` | **Tidak**, tetapi digerbang | berguna untuk papan tulis; hanya boleh mengisi slot yang diprediksi grid + 2 tetangga, dan tidak boleh `SURE` |
| Runtime CV native baru (ONNX/TFLite) | **Tidak** | melanggar desain “tanpa AI untuk geometri”, menambah APK dan risiko JNI |
| VLM di jalur baca | **Tidak** | 15–40 s, 300–500 MB, LMK |
| Sauvola/CLAHE tambahan | **Tidak** | kontras lokal sudah ada; masalahnya scope, bukan ambang |

**Risiko yang tersisa:** (1) foto layar miring ekstrem dapat membuat `surface` salah; fallback memakai seluruh frame + gerbang teks, sehingga hasilnya lebih konservatif, bukan salah. (2) Grafik dengan dua seri berwarna mirip dapat tergabung; mitigasinya deteksi dua klaster + legenda, dan tandai `uncertain`. (3) `RDP ε` terlalu besar dapat menggabungkan dua ruas pendek; fixture `two-series` dan `paper-parabola` mengunci regresi ini.

---

## 10. Referensi

**Kode (path relatif terhadap repo):**
- [`app/src/lib/read-board.ts`](../../app/src/lib/read-board.ts) — orkestrasi baca, `OCR_SIDE`/`INK_SIDE`, re-OCR pita sumbu, injeksi tebakan (`:129`).
- [`app/src/lib/vision/ink.ts`](../../app/src/lib/vision/ink.ts) — `toGray`, `boardArea`, `inkMask`, `straightLines`, `findInk`, `findCurveMarkers`.
- [`app/src/lib/vision/scene.ts`](../../app/src/lib/vision/scene.ts) — `looksLikeText`, `scaleOf`, `unreadMarks`, `fixScales`, `trend`, `buildBoard`.
- [`app/src/lib/vision/interpret.ts`](../../app/src/lib/vision/interpret.ts) — `smoothPolyline`, `classifyCurve`, `analyzeGraph`, `analyzeGeneralBoard`.
- [`app/src/lib/board.ts`](../../app/src/lib/board.ts) — `AxisScale`/`AxisTick`, `BoardAnalysis`, `Board`, `BoardLine`.
- [`app/src/ui/RabaCanvas.tsx`](../../app/src/ui/RabaCanvas.tsx) — proyeksi tick, badge, de-overlap label.

**Dokumen internal:**
- [`docs/research/vision-pipeline-strategy.md`](./vision-pipeline-strategy.md) — audit `F1–F5`/`G1–G4` dan Opsi C.
- [`docs/technical-plan.md`](../../docs/technical-plan.md) — prinsip (`:7-10`), pipeline (`:62`), “never a guess” (`:70`), accuracy set (`:130`), risiko (`:140-143`).
- [`docs/product-definition.md`](../../docs/product-definition.md) — offline-first (`:19`, `:87`), persetujuan cloud (`:108`).

**Sumber eksternal:**
- React Native ExecuTorch — [LLM Chat & Generation](https://docs.swmansion.com/react-native-executorch/docs/extensions/llm-chat-and-generation), [Supported Models](https://docs.swmansion.com/react-native-executorch/docs/fundamentals/supported-models), [Models & Tensors](https://docs.swmansion.com/react-native-executorch/docs/core-and-advanced/models-and-tensors), [Native Libraries](https://docs.swmansion.com/react-native-executorch/docs/core-and-advanced/native-libraries), [Benchmarks](https://docs.swmansion.com/react-native-executorch/docs/benchmarks).
- Liquid AI — [LFM2-VL-450M](https://huggingface.co/LiquidAI/LFM2-VL-450M) (450.822.656 parameter; BF16 901.692.416 byte).
- TECNO — [Pova Curve 5G tech specs](https://www.tecno-mobile.com/phones/tech-specs/techspecs/pova-curve-5g/); GSMArena — [hands-on & spesifikasi](https://www.gsmarena.com/tecno_pova_curve_hands_on-review-2845.php).

**Arsip commit:** `0274c00` (VLM 256 px/160 token/timeout 20 s), `c059217` (penghapusan VLM lokal + slot `VisionEnhancer`).
