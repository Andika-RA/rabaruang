# Audit Pipeline Visi & Strategi Arsitektur General-STEM RabaRuang

> **Basis audit:** Repo `Andika-RA/rabaruang`, branch `feat/live-vlm-vision-pipeline` (commit `d055831`), baseline `bun test src` **132/132 pass** (`vision.test.ts`: 88/88 pass).  
> **Catatan bukti:** Semua temuan kode berasal dari pembacaan langsung working tree dan probe reproduksi deterministik. Fakta eksternal mengutip sumber primer resmi; angka dari agregator pihak ketiga ditandai **[sekunder]**, dan metrik yang belum diukur langsung di perangkat target ([`docs/product-definition.md#L124`](../../docs/product-definition.md#L124): Samsung Galaxy A55, Exynos 1480 / Xclipse 530, 8 GB RAM) ditandai **[belum terverifikasi]**.

---

## Ringkasan Eksekutif

RabaRuang sudah memiliki fondasi deteksi garis + `PP-OCRv6` lokal yang kuat, tetapi mengalami **dua kategori masalah** menuju "titik wow": (1) dua cacat deterministik pada pipeline CV (`ink.ts` & `scene.ts`) yang memotong sumbu X pada foto berbayang/terputus dan menghapus marker `X` lewat `eraseRects`, serta (2) **seam AI yang mati total** (`setVisionEnhancer` tidak pernah dipanggil) disertai penyempitan kosakata 7 `kind` VLM menjadi 4 `Board["kind"]` (`3d_solid`, `2d_geometry`, dan `circuit` turun menjadi caption-only di bawah `diagram`).

**Rekomendasi utama:**
1. **Perbaiki kualitas geometri & titik penting secara deterministik terlebih dahulu (~0 ms tambahan):** terapkan fix `F1–F5` (toleransi bayangan `boardArea`, penggabungan segmen kolinear, perluasan sumbu ke tick terluar) dan `G1–G4` (proteksi tinta sebelum `eraseRects`, pencarian marker `X` pada mask pra-hapus di sekitar garis). **Jangan** tambah Sauvola/CLAHE, perspective warp penuh, atau runtime CV kedua (`onnxruntime-react-native` / TFLite) sebelum demo.
2. **Adopsi Arsitektur Opsi C + Opsi A Opt-In (Tulang Punggung Offline + Eskalasi Cloud Konsensual):**
   - **Tulang punggung produk (selalu aktif, 100% offline, patuh [`docs/product-definition.md#L19`](../../docs/product-definition.md#L19) & [`#L87`](../../docs/product-definition.md#L87)):** CV deterministik + `PP-OCRv6 Small` (`~24 MB`, sudah terpasang) + ekspansi struktur General-STEM di `Board` + (tahap lanjutan) classifier tipe papan kecil di ExecuTorch (`useClassifier`).
   - **Layer semantik General-STEM instan ("titik wow" untuk 3D solid, geometri 2D, rangkaian, flowchart kompleks, rumus):** implementasikan `VisionEnhancer` melalui **thin proxy serverless** ke **`gemini-3.5-flash-lite`** (bukan `gemini-2.5-flash` yang akan dimatikan `2026-12-01`), dengan foto di-downscale ke `≤768 px` (`258` token gambar), `responseSchema` terstruktur, dan `thinkingLevel: "minimal"`, yang **dikunci di balik toggle opt-in eksplisit** di `Prefs` & `Settings` sesuai [`docs/product-definition.md#L108`](../../docs/product-definition.md#L108).
   - **Mengapa bukan Opsi B (VLM On-Device) untuk saat ini:** `react-native-executorch` saat ini dikompilasi **CPU XNNPACK only** (`backends: ["xnnpack"]` di `app/package.json:53-60`) yang sudah terbukti hang dengan `LFM 2.5 VL 450M` (`c059217`); `llama.rn` OpenCL hanya teruji pada **Qualcomm Adreno 700+** (sedangkan Galaxy A55 memakai **AMD/Samsung Xclipse 530**) dan punya isu crash VLM upstream di Android; `react-native-litert-lm` (`Gemma 4 E2B`) paling menjanjikan untuk jangka menengah (unduhan `2.58 GB`, constrained JSON), tetapi terlalu berisiko untuk demo sebelum diukur langsung pada GPU Xclipse 530.

---

## 1. Audit Pipeline CV & Evaluasi Preprocessing (`feat/live-vlm-vision-pipeline`)

### 1.1 Masalah 1: Sumbu X terpotong sebelum tick `3` dan `4`

**Mengapa tampilan menunjukkan tick `3`/`4` melayang dan kaki kanan parabola di `4` terputus:**  
[`RabaCanvas.tsx`](../../app/src/ui/RabaCanvas.tsx) menggambar batang sumbu langsung dari endpoint segmen (`axisArrowPath` `:66-78`, `:162-175`), tetapi menggambar **tick dan garis bantu putus-putus secara independen** dari hasil kalibrasi OCR (`projectTicks` `:102-107`, `:142-157`). Jika segmen sumbu berhenti lebih awal daripada angka tick hasil OCR, label dan tick tetap muncul melayang di ruang kosong.

Audit kode dan 9 probe reproduksi (`800×600`) menemukan **5 mekanisme** pemotongan sumbu:

| # | Mekanisme | Lokasi Kode | Bukti Reproduksi |
|---|---|---|---|
| 1 | **Amputasi bayangan oleh `boardArea`** — `near = Math.max(40, colour * 0.35)` dan pertumbuhan wilayah berhenti saat `data[j] < colour * 0.4`. Pada kertas `colour = 228`, `low = 91`; bayangan `0.35×` (`80`) dikeluarkan dari convex hull `inside`, sehingga `inkMask` memaksa nilai `0` untuk sumbu X sekaligus kaki kanan kurva di area bayangan. | [`ink.ts:63`](../../app/src/lib/vision/ink.ts#L63), [`:97-98`](../../app/src/lib/vision/ink.ts#L97-L98), [`:120-138`](../../app/src/lib/vision/ink.ts#L120-L138), [`:183-186`](../../app/src/lib/vision/ink.ts#L183-L186) | Probe bayangan (`soft80 f0.35`): mask/strength `595..770 = 0`, sumbu berhenti di `726/1000`, dan kurva pada `x=700` ikut hilang (`0`). |
| 2 | **Putus tinta memecah segmen; `buildBoard` hanya mengambil satu segmen.** `straightLines` menghasilkan satu `Segment` per komponen, lalu `buildBoard` hanya menyimpan satu segmen `axes.x`. Potongan ujung kanan berubah menjadi `role: "link"` ("Garis lurus") dan dibuang oleh `inGraph`. | [`ink.ts:374-439`](../../app/src/lib/vision/ink.ts#L374-L439), [`scene.ts:700-708`](../../app/src/lib/vision/scene.ts#L700-L708) | Gap `6 px` di `x=540` menghasilkan 2 segmen horizontal; papan hanya memilih segmen kiri (berhenti `673/1000`). |
| 3 | **Ujung sumbu ditelan kurva.** Jika potongan ujung kanan ditolak sebagai garis lurus, `carriesOn` (belokan `<30°`, jarak `<= 0.1*diagonal`) menempelkannya sebagai ekor kurva. | [`scene.ts:836-849`](../../app/src/lib/vision/scene.ts#L836-L849) | Potongan kanan `158 px` (`< minLength 160 px`) ditelan menjadi ujung kurva datar di level sumbu. |
| 4 | **`minLength` membuang ekor sumbu yang terpisah.** `minLength = Math.min(along * 0.2, shortSide * 0.28)` (`160 px` pada `800×600`) menolak ekor sepanjang `158 px`. | [`ink.ts:371`](../../app/src/lib/vision/ink.ts#L371), [`:377`](../../app/src/lib/vision/ink.ts#L377) | Ekor `158 px` gugur sebelum bisa digabung. |
| 5 | **Tidak ada jalur pemulihan parsial.** `leaningLine` hanya dipanggil bila satu orientasi *hilang total*, dan `through` di `findInk` hanya mengembalikan garis lurus yang sudah utuh sebelum `eraseRects`. | [`ink.ts:988-990`](../../app/src/lib/vision/ink.ts#L988-L990), [`:1055-1062`](../../app/src/lib/vision/ink.ts#L1055-L1062) | Box OCR di atas sumbu terpulihkan, namun sumbu yang terputus di level `inkMask`/segmen tidak pernah diperpanjang ke tick. |

**Perbaikan deterministik minimal (`F1–F5`):**
- **`F1` — Gabung segmen kolinear sebelum dikonsumsi:** di akhir `findInk` ([`ink.ts:1121`](../../app/src/lib/vision/ink.ts#L1121)) atau tepat setelah `straightLines`, gabungkan segmen berorientasi sama dengan offset tegak lurus `<= max(4, diagonal * 0.008)` dan jarak celah `<= diagonal * 0.02` (toleransi pen-lift yang sudah dipakai di `scene.ts:841`).
- **`F2` — Bangun sumbu sebagai union segmen kolinear:** di [`scene.ts:700-708`](../../app/src/lib/vision/scene.ts#L700-L708), setelah memilih pasangan sumbu terbaik, perluas `axes.x` dan `axes.y` dengan semua segmen kolinear yang selaras (`bend < π/36`, offset `<= max(4, diagonal * 0.006)`) sehingga ekor sumbu tidak jatuh ke `link` atau kurva.
- **`F3` — Perpanjang ujung sumbu hingga proyeksi tick terluar yang terikat:** setelah `fitAxisScale` ([`scene.ts:748-773`](../../app/src/lib/vision/scene.ts#L748-L773)), jika proyeksi `rawTicks` berada di luar ujung segmen sejauh `< diagonal * 0.05` dan berasal dari angka tick yang benar-benar berada di sisi sumbu, tarik ujung segmen ke proyeksi tick tersebut.
- **`F4` — Longgarkan ambang panjang ekor segmen:** di [`ink.ts:371`](../../app/src/lib/vision/ink.ts#L371), turunkan `0.2 * along` → `0.12 * along` (`96 px` pada `800 px`, tetap aman jauh di atas goresan huruf teks).
- **`F5` — Longgarkan toleransi bayangan `boardArea`:** di [`ink.ts:63`](../../app/src/lib/vision/ink.ts#L63), ubah `near = Math.max(40, colour * 0.35)` → `Math.max(40, colour * 0.55)`, dan di [`ink.ts:97`](../../app/src/lib/vision/ink.ts#L97), `low = colour * 0.4` → `colour * 0.22` (gerbang tepi tajam `SOFT = 12` tetap menjaga kertas tidak melebar ke meja).

---

### 1.2 Masalah 2: 3 Marker `X` (`P1`, `P2`, `P3`) pada kurva hilang

Deteksi geometris `findCurveMarkers` sebenarnya **sudah bekerja** ketika tinta utuh (`[360,240] [475,141] [590,240]` → `P1, P2, P3` pada probe `800×600`). Masalahnya adalah **4 gerbang sebelum/sekitarnya menghapus bukti tintanya**:

1. **`eraseRects` menghapus silang `X` yang dibaca OCR:** [`read-board.ts:109`](../../app/src/lib/read-board.ts#L109) mengirim seluruh rect hasil `looksLikeText` (`:361`), yang menganggap `x`, `X`, `×` sebagai teks valid. `eraseRects` ([`ink.ts:252-261`](../../app/src/lib/vision/ink.ts#L252-L261)) menghapus piksel di dalam rect + padding `2 px`, dan `through` (`:988-990`) **hanya mengembalikan piksel garis lurus** — sehingga tanda `X` lenyap sebelum `findCurveMarkers` berjalan.
2. **Dilasi 3 px di sekitar garis menghapus `X` di kaki kurva:** [`ink.ts:1063-1067`](../../app/src/lib/vision/ink.ts#L1063-L1067) membuang semua piksel dalam radius `3 px` dari sumbu (`rest = mask & ~around`). Jika tanda `X` digambar di kaki kurva yang menempel pada sumbu X, separuh atau seluruh silangnya ikut terbuang hingga di bawah batas komponen `diagonal * 0.06`.
3. **Jalur cadangan OCR terlalu ketat:** [`scene.ts:665`](../../app/src/lib/vision/scene.ts#L665) (`isCrossMarker = /^[xX×+*]$/`) gagal jika OCR menggabung silang dengan angka di dekatnya (misalnya `"4x"`).
4. **Test suite hanya menguji kasus tanpa rect OCR:** [`vision.test.ts:72-84`](../../app/src/lib/vision/vision.test.ts#L72-L84) mengirim `textRects = []`, sehingga regresi penghapusan `X` oleh OCR tidak pernah tertangkap unit test.

**Perbaikan deterministik minimal (`G1–G4`):**
- **`G1` — Proteksi komponen yang melampaui box OCR:** sebelum `eraseRects` ([`ink.ts:984`](../../app/src/lib/vision/ink.ts#L984)), simpan `const before = mask.data.slice()` dan jalankan pelabelan komponen sekali. Setelah `eraseRects`, pulihkan piksel komponen mana pun yang bounding box-nya **keluar dari rect OCR + 2 px** (otomatis menyelamatkan kurva, sumbu, dan tanda `X` yang menyentuh kurva).
- **`G2` + `G3` — Jalankan `findCurveMarkers` pada mask `before` di koridor kurva:** di [`ink.ts:1093-1098`](../../app/src/lib/vision/ink.ts#L1093-L1098), berikan piksel dari `before` (pra-hapus dan pra-pengurangan `around`) dalam bounding box stroke `± max(6, round(diagonal * 0.006))`, dengan penjaga jumlah piksel agar rumpun angka di samping kurva tidak ikut terbaca. Ini menyelamatkan baik `X` terisolasi yang dikotaki OCR maupun `X` yang menempel pada kaki sumbu.
- **`G4` — Toleransi token OCR & radius dedup:** perluas `isCrossMarker` ([`scene.ts:665`](../../app/src/lib/vision/scene.ts#L665)) untuk tanda baca tipis `/^[.,;:]?[xX×+*][.,;:]?$/`, tangani gabungan digit+silang (mis. `"4x"`) yang berada dalam `diagonal * 0.03` dari kurva di [`scene.ts:969`](../../app/src/lib/vision/scene.ts#L969), dan perkecil radius dedup di [`scene.ts:1019`](../../app/src/lib/vision/scene.ts#L1019) dari `diagonal * 0.06` (`60 px`) ke `diagonal * 0.03` (`30 px`).

---

### 1.3 Evaluasi Tahap Preprocessing Tambahan

Berdasarkan audit [`frame.ts`](../../app/src/lib/vision/frame.ts), [`ink.ts`](../../app/src/lib/vision/ink.ts), dan [`read-board.ts`](../../app/src/lib/read-board.ts):

| Tahap Kandidat | Status Saat Ini di Kode | Verdict | Alasan & Dampak Latensi |
|---|---|---|---|
| **Fix 2 Bug CV (`F1–F5`, `G1–G4`)** | Belum diterapkan | **WAJIB & CUKUP untuk grafik** | Biaya `~0–1 ms` pada array `800×600` (`components()` tambahan), langsung menuntaskan sumbu terpotong, bayangan kertas, dan marker `X`. |
| **Adaptive background division (Sauvola / CLAHE)** | **Sudah ada** di [`ink.ts:160-247`](../../app/src/lib/vision/ink.ts#L160-L247) (integral image local mean `r = max(7, max(w,h)/40)` + morphological background closing/opening) + [`read-board.ts:148-153`](../../app/src/lib/read-board.ts#L148-L153) (2–98% contrast stretch pada crop OCR). | **TIDAK PERLU ditambah** | Kegagalan berasal dari `boardArea` (`low = colour * 0.4`) dan penghapusan segmen/rect, bukan kontras lokal. |
| **Perspective / paper auto-crop** | Tidak ada; [`leaningLine`](../../app/src/lib/vision/ink.ts#L444-L449) hanya menoleransi kemiringan `≤15°` jika sumbu hilang. | **ROI Menengah — Pasca-Demo** | Memotret kertas miring menurunkan akurasi jarak tick proporsional, tetapi berisiko false-crop jika sudut kertas terpotong frame. Jika nanti dikerjakan, gunakan estimasi quad kertas dari `closedShape` + `corners` (`shapes.ts`, `~10–20 ms` di JS `800×600`). |
| **Model CV ringan (ONNX/TFLite line/keypoint/seg)** | Tidak ada runtime ONNX/TFLite; ExecuTorch hanya memakai `XNNPACK` + `PP-OCRv6 Small`. | **TOLAK untuk ekstraksi garis** | Melanggar desain inti (`ink.ts:1-3`, `technical-plan.md:8`: CV tanpa AI), menambah runtime native baru (risiko konflik `jniLibs` / ukuran APK), dan menambah `80–300 ms` per frame padahal fix deterministik selesai dalam `<1 ms`. |

---

## 2. Audit Seam `VisionEnhancer` & Celah General-STEM

Audit terhadap [`vlm.ts`](../../app/src/lib/vlm.ts), [`vlm-provider.tsx`](../../app/src/lib/vlm-provider.tsx), [`scene.ts`](../../app/src/lib/vision/scene.ts), [`board.ts`](../../app/src/lib/board.ts), [`board.tsx`](../../app/src/app/board.tsx), [`index.tsx`](../../app/src/app/index.tsx), [`live.tsx`](../../app/src/app/live.tsx), [`prefs.ts`](../../app/src/lib/prefs.ts), dan [`settings.tsx`](../../app/src/app/settings.tsx) menemukan 7 celah struktural utama:

1. **Seam `VisionEnhancer` berstatus DEAD CODE:** [`setVisionEnhancer`](../../app/src/lib/vlm.ts#L27) tidak pernah dipanggil di mana pun dalam `app/src`. Akibatnya [`board.tsx:63`](../../app/src/app/board.tsx#L63) selalu mendapat `null`, `vlmStatus` terkunci di `"idle"`, serta badge `"Diperkaya AI"` (`:277-278`), blok insights (`:303-306`), dan tombol `"Verifikasi ulang AI"` (`:349-353`) tidak pernah aktif.
2. **Status onboarding PHANTOM:** [`vlm-provider.tsx:11-26`](../../app/src/lib/vlm-provider.tsx#L11-L26) mengembalikan `READY_NOOP` (`isReady: true`), sementara [`index.tsx:69-82`](../../app/src/app/index.tsx#L69-L82) masih menampilkan baris checklist hijau **"Model visi STEM (LFM 2.5 VL) · Siap · verifikasi & analisis otomatis saat Raba"** padahal model tersebut sudah dihapus (`c059217`).
3. **Ketidakcocokan kosakata General-STEM (7 vs 4):** `VlmHints.kind` mendukung 7 tipe (`graph | 3d_solid | 2d_geometry | flowchart | circuit | formula | diagram` di [`scene.ts:667-675`](../../app/src/lib/vision/scene.ts#L667-L675)), tetapi `Board["kind"]` ([`board.ts:103`](../../app/src/lib/board.ts#L103)) hanya mengenal 4 tipe (`graph | flowchart | diagram | formula`) dan `finalKind` ([`scene.ts:1104-1111`](../../app/src/lib/vision/scene.ts#L1104-L1111)) membuang `3d_solid`, `2d_geometry`, serta `circuit` kembali ke `diagram`. Akibatnya hasil VLM untuk bangun ruang/rangkaian hanya mengubah teks caption, bukan struktur papan atau navigasi Raba.
4. **Prompt saat ini hanya mengirim teks ke VLM:** `buildVlmRefinePrompt` ([`vlm.ts:40-55`](../../app/src/lib/vlm.ts#L40-L55)) mengirim maks 20 token OCR dan sensus stroke CV; `photoUri` ([`vlm.ts:13`](../../app/src/lib/vlm.ts#L13)) tidak punya kontrak resize (`≤768 px`), padahal `read-board.ts` memproduksi hingga `1280 px` (`2–3×` biaya token gambar).
5. **Tidak ada gerbang privasi/consent untuk mode online:** [`prefs.ts`](../../app/src/lib/prefs.ts) dan [`settings.tsx`](../../app/src/app/settings.tsx) tidak memiliki preferensi izinkan AI cloud. Mengaktifkan cloud secara diam-diam melanggar [`docs/product-definition.md#L19`](../../docs/product-definition.md#L19), [`#L87`](../../docs/product-definition.md#L87), dan [`#L108`](../../docs/product-definition.md#L108) (mengirim data keluar ponsel membutuhkan persetujuan eksplisit).
6. **Celah aksesibilitas & timeout pada `board.tsx`:** `board.tsx:76` memakai timeout keras `15000 ms` yang jatuh ke status `"error"` (`"Mode deterministik aktif"`), dan penyelesaian pengayaan AI di `AnalysisPanel` (`:278`, `:294-298`, `:303`) belum diumumkan melalui `AccessibilityInfo.announceForAccessibility` untuk pengguna TalkBack.
7. **`live.tsx` tidak terhubung ke `vlm.ts`:** [`live.tsx`](../../app/src/app/live.tsx) hanya menjalankan gating `240 px` + `1 s` jeda termal (`:40-44`) dan merender `BoardView`; tidak ada panggilan AI di loop live kamera (hal ini positif untuk mencegah panas/boros kuota dan perlu dipertahankan: AI hanya dipicu saat snapshot `BoardView` terbentuk).

---

## 3. Evaluasi Opsi Layer Pemahaman Semantik General-STEM

### 3.1 Opsi A — Hybrid (CV + `PP-OCRv6` Offline + Cloud Vision via `VisionEnhancer`)

- **Model yang tepat:** **`gemini-3.5-flash-lite`** ([Model Page](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite), [Pricing](https://ai.google.dev/gemini-api/docs/pricing)). Jangan hardcode `gemini-2.5-flash`: di Gemini API `gemini-2.5-flash` resmi tutup `2026-12-01` dan auto-route ke `gemini-3.5-flash-lite` (di Vertex AI pensiun `2026-10-20`; akses 2.5 juga dibatasi untuk pengguna aktif lama) ([Deprecations](https://aistudio.google.com/docs/deprecations), [Vertex 2.5 Flash](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/models/gemini/2-5-flash)).
- **Kontrol latensi (`thinkingConfig`):** Google tidak mempublikasikan angka TTFT resmi; **[sekunder]** benchmark Artificial Analysis mencatat TTFT rata-rata `4.38 s` (`327 tok/s`) untuk `gemini-3-5-flash-lite` ([Artificial Analysis](https://artificialanalysis.ai/models/gemini-3-5-flash-lite)). Di endpoint `generateContent`, token *thinking* diproduksi sebelum teks JSON muncul. Dokumentasi resmi ([Thinking Docs](https://aistudio.google.com/docs/thinking.md?generate-content=true)) mendefinisikan `generationConfig.thinkingConfig.thinkingLevel = "minimal"` (*"Near-off thinking, lowest latency"*) untuk seri Gemini 3.5 (jangan kirim `thinkingBudget` bersamaan karena memicu **HTTP 400**). Untuk `gemini-2.5-flash` (jika dipakai sementara) gunakan `thinkingBudget: 0`, sedangkan untuk `2.5-flash-lite` jangan kirim field thinking.
- **Biaya & ukuran gambar:** Pada aturan token resmi Google ([Token Counting](https://aistudio.google.com/docs/tokens)), gambar `≤384 px` di kedua sisi = `258` token, dan gambar lebih besar dipotong ke tile `768×768` masing-masing `258` token. Resize foto ke **sisi panjang `≤768 px`** memberi `4×` piksel linier lebih tajam dibanding `384 px` dengan biaya token identik (**`258` token**, `~$0.000077` pada tarif `$0.30 / 1M` input; total 1 papan `~$0.0008`). `responseSchema` multimodal didukung langsung ([Structured Output](https://firebase.google.com/docs/ai-logic/generate-structured-output)) dan dapat langsung dipetakan ke `VlmRefinementInput`.
- **Keamanan API key:** Dokumentasi resmi melarang keras menanamkan API key di kode klien (`@google/genai`: *"Avoid exposing API keys in client-side code"*, [API Keys Best Practices](https://ai.google.dev/gemini-api/docs/api-key), [Open Secrets](https://cloud.google.com/blog/topics/developers-practitioners/api-keys-are-open-secrets)). Jalur terbersih adalah **thin serverless proxy** (~30 baris) yang menyimpan key dan mengembalikan JSON tervalidasi, serta mematuhi [`docs/product-definition.md#L87`](../../docs/product-definition.md#L87) (pengguna tidak perlu menyediakan key sendiri).
- **Alternatif cloud cepat:** Groq (`qwen/qwen3.8-27b`, `$0.80/$4.00 per 1M`, [Groq Models](https://console.groq.com/docs/models), [Groq Vision](https://console.groq.com/docs/vision)) atau OpenRouter di belakang proxy yang sama jika butuh fallback latensi/kuota.

### 3.2 Opsi B — Full Offline On-Device VLM

Evaluasi langsung terhadap target perangkat [`docs/product-definition.md#L124`](../../docs/product-definition.md#L124) (**Samsung Galaxy A55, Exynos 1480, GPU Xclipse 530 RDNA2, 8 GB RAM**):

1. **`react-native-executorch` (`0.11.0` sudah terpasang):**
   - Mendukung `LFM2_5_VL_450M`, `LFM2_5_VL_1_6B`, dan `GEMMA4_OMNI_E2B` pada backend `XNNPACK`, `MLX`, dan `Vulkan` (Android GPU) ([Supported Models](https://docs.swmansion.com/react-native-executorch/docs/fundamentals/supported-models)).
   - **Celah konfigurasi saat ini:** [`app/package.json:53-60`](../../app/package.json#L53-L60) hanya mengaktifkan `backends: ["xnnpack"]` (`enableVulkan: false` terkonfirmasi di `rne-build-config.json`). Mengaktifkan Vulkan menambah `+10.3 MB` pada arm64 ([Native Libraries](https://docs.swmansion.com/react-native-executorch/docs/core-and-advanced/native-libraries)).
   - Dokumentasi resmi [ExecuTorch Vulkan](https://github.com/pytorch/executorch/blob/main/backends/vulkan/vulkan-overview.md) menargetkan Android Vulkan 1.1 secara umum (tidak membatasi Adreno), tetapi tidak ada benchmark resmi Xclipse 530 dan model `LFM 2.5 VL 450M` (XNNPACK) sebelumnya sudah gagal/hang di HP uji (`c059217`), sementara model `1.2B` sudah memicu `Insufficient RAM` pada beberapa konfigurasi di tabel resmi ([Memory Benchmarks](https://docs.swmansion.com/react-native-executorch/docs/0.10.0-legacy/benchmarks/memory-usage)). **Status Vulkan Xclipse 530: [belum terverifikasi].**
2. **LiteRT-LM / `react-native-litert-lm` (`0.9.0`) + `Gemma 4 E2B`:**
   - [LiteRT-LM](https://github.com/google-ai-edge/LiteRT-LM) ([Android Docs](https://developers.google.com/edge/litert-lm/android)) mendukung GPU dan NPU Android, dengan catatan resmi `engine.initialize()` dapat memakan waktu **hingga 10 detik**.
   - [Gemma 4 E2B](https://gemma.ai/models/gemma-4/) memiliki ukuran mobile Q4 `1.1 GB` (multimodal teks+gambar+audio native) dan paket unduhan `react-native-litert-lm` untuk `GEMMA_4_E2B_IT` sekitar **`2.58 GB`** ([npm `react-native-litert-lm`](https://www.npmjs.com/package/react-native-litert-lm), [GitHub](https://github.com/hung-yueh/react-native-litert-lm)). Mendukung Nitro Modules (kompatibel Expo 58 / RN 0.88 / New Arch) dan **constrained JSON decoding** via JSON Schema.
   - **Risiko:** library `0.9.0` dikelola pengembang tunggal, butuh dev build baru + unduhan `2.58 GB`, dan perilaku OpenCL delegate pada **Xclipse 530** belum teruji (**[belum terverifikasi]**).
3. **`llama.rn` (`0.12.x` stabil / `0.13.0-rc.12`) + `SmolVLM2` / `Qwen3-VL-2B`:**
   - Mendukung New Architecture, Expo config plugin, `mmproj` ([llama.cpp mtmd](https://github.com/ggml-org/llama.cpp/blob/master/tools/mtmd/README.md)), serta GBNF/JSON schema ([`llama.rn`](https://github.com/mybigday/llama.rn)).
   - **Kendala kritis:** dokumentasi resmi `llama.rn` menyatakan GPU OpenCL Android hanya teruji pada **Qualcomm Adreno 700+** — di **Galaxy A55 (Xclipse 530)** besar kemungkinan jatuh ke CPU fallback (`~1–5 tok/s` + prefill gambar multi-detik; bahkan `Qwen3-VL-2B` baru mencapai `44–48 tok/s` pada Snapdragon 8 Elite Gen 5 Adreno per [HuggingFace Qualcomm](https://huggingface.co/qualcomm/Qwen3-VL-2B-Instruct)). Selain itu terdapat bug crash C++ VLM Android upstream ([llama.cpp #17351](https://github.com/ggml-org/llama.cpp/issues/17351), [llama.rn #356](https://github.com/mybigday/llama.rn/issues/356)).

### 3.3 Opsi C — Multi-Stage (CV + `PP-OCRv6` + Classifier/Tools Lokal + Eskalasi Opsional)

- Sesuai langsung dengan filosofi [`docs/technical-plan.md#L7-L8`](../../docs/technical-plan.md#L7-L8): *"small specialised tools, not one large AI model"*.
- `PP-OCRv6 Small` (`7.7M` params, `~24 MB`, dirilis PaddleOCR v3.7.0 [Releases](https://github.com/PaddlePaddle/PaddleOCR/releases)) sudah terpasang ([`ocr.tsx:19`](../../app/src/lib/ocr.tsx#L19)) dan berjalan `~1.03–1.09 s` pada perangkat kelas S24/OnePlus 12 ([ExecuTorch Benchmarks](https://docs.swmansion.com/react-native-executorch/docs/0.10.0-legacy/benchmarks/inference-time)).
- Celah utama saat ini adalah klasifikasi jenis papan (`scene.ts:1068` masih memakai 4 aturan if-else kasar) dan rumus LaTeX (`PP-FormulaNet` **belum tersedia** di `react-native-executorch 0.11.0`, sehingga harus diekspor sebagai `.pte` kustom [Custom Export](https://docs.swmansion.com/react-native-executorch/docs/core-and-advanced/exporting-custom-models) atau diserahkan ke eskalasi AI saat online). Classifier visual 7-kelas (`~2–10M` param via `useClassifier` ExecuTorch) dapat berjalan dalam puluhan milidetik di CPU XNNPACK tanpa runtime baru.

### 3.4 Matriks Perbandingan Opsi

| Dimensi | **Opsi A: Hybrid Cloud** (`gemini-3.5-flash-lite` via proxy) | **Opsi B1: ExecuTorch** (`LFM2.5-VL 450M` Vulkan) | **Opsi B2: LiteRT-LM** (`Gemma 4 E2B`) | **Opsi B3: `llama.rn`** (`Qwen3-VL-2B` / `SmolVLM2`) | **Opsi C + A Opt-In** (Tulang Punggung CV+OCR+Classifier + Eskalasi A) |
|---|---|---|---|---|---|
| **Latensi hasil awal** | `~2–5 s` (tergantung `thinkingLevel: "minimal"` & jaringan; **[sekunder]** default `4.38 s` TTFT) | Pernah hang `>20 s` di CPU (`c059217`); Vulkan Xclipse **[belum terverifikasi]** | Init hingga `10 s` + inferensi GPU/NPU **[belum terverifikasi]** | `44–48 tok/s` hanya di SD 8 Elite Adreno; perkiraan `1–5 tok/s` CPU di A55 | **~1 s** hasil raba & ringkasan offline; `+2–5 s` pengayaan semantik jika online & opt-in |
| **Ukuran app / unduhan** | **+0 MB** | `+10.3 MB` APK (Vulkan) + `~0.3–0.4 GB` model | `+Nitro/LiteRT` + **`2.58 GB`** unduhan model | `+llama.rn` + `1.5–2.8 GB` (GGUF + `mmproj`) | **+0 MB** (OCR sudah ada); `+~10 MB` jika tambah classifier `.pte` |
| **RAM tambahan** | ~0 MB | `~1.3–1.6 GB` (bersama OCR) | `1.1–2.5 GB` + KV cache | `2.0–3.5 GB` | ~0 MB (atau minimal untuk classifier kecil) |
| **Kompatibilitas Galaxy A55** | Semua HP berkoneksi | Vulkan pada Xclipse 530 belum terverifikasi | OpenCL pada Xclipse 530 belum terverifikasi | OpenCL Adreno-only → CPU fallback | **Tertinggi** (XNNPACK + proxy HTTPS) |
| **Kualitas Grafik** | Sangat baik | Lemah | Baik | Baik | **Sangat baik** (geometri presisi dari CV + verifikasi semantik) |
| **Kualitas 3D/2D/Rangkaian/Flowchart** | **Terbaik** (pemahaman semantik luas) | Buruk | Baik | Baik | **Terbaik saat online**; flowchart & 2D dasar **sudah jalan offline** |
| **Kepatuhan `product-definition.md`** | Melanggar offline-first jika wajib | Patuh | Patuh | Patuh | **Patuh penuh** (inti 100% offline, AI cloud opt-in eksplisit) |
| **Risiko Live Demo** | Ketergantungan Wi-Fi/kuota | Risiko hang terulang | Unduhan `2.58 GB` & risiko OpenCL Exynos | Risiko crash C++ VLM upstream | **Terendah** (kanvas raba instan tidak pernah macet) |

---

## 4. Rekomendasi Arsitektur & Invarian Rilis

### 4.1 Arsitektur Target ("Titik Wow" yang Realistis)
1. **Lapisan 1 — Kanvas Raba & OCR Deterministik (Selalu Aktif, Offline, `<1.2 s`):**
   - Perbaikan CV `F1–F5` dan `G1–G4` menjamin sumbu X penuh, kurva mulus pada kertas berbayang, serta seluruh marker `X` (`P1`, `P2`, `P3`) terdeteksi beserta koordinat kalibrasinya.
   - `BoardView` langsung interaktif untuk eksplorasi suara/getar & TalkBack tanpa menunggu jaringan.
2. **Lapisan 2 — Adapter `GeminiProxyEnhancer` di Slot `VisionEnhancer` (Opt-In Online, Non-Blocking):**
   - Diaktifkan lewat toggle baru di Settings (`Prefs.onlineVision`, default `false` saat mode pesawat / offline) + pembaruan copy onboarding di `index.tsx`.
   - Resize foto ke `≤768 px` (`expo-image-manipulator`), kirim ke thin proxy (`gemini-3.5-flash-lite`, `thinkingLevel: "minimal"`, `responseSchema` ketat sesuai `VlmRefinementInput`), dengan timeout `8 s` (`AbortSignal` yang sudah tersedia di `vlm.ts:16`) dan pengumuman TalkBack yang ramah saat hasil siap.
   - **Perluas skema `Board`:** dukung `stemKind` atau perluas `Board["kind"]` untuk `3d_solid`, `2d_geometry`, dan `circuit` agar `AnalysisPanel` dan `RabaCanvas` bisa merender/menyuarakan struktur General-STEM (bukan sekadar mengganti caption di atas `"diagram"`).
3. **Lapisan 3 — Penguatan Offline Pasca-Demo (Opsi C → B):**
   - Tambahkan classifier 7-kelas ringan (`useClassifier` di ExecuTorch) agar deteksi `3d_solid` / `circuit` / `2d_geometry` / `formula` membaik bahkan saat offline dan hanya mengeskalasi ke cloud bila keyakinan rendah.
   - Eksperimen `react-native-executorch` Vulkan & `react-native-litert-lm` (`Gemma 4 E2B`) **hanya** setelah benchmark termal + kecepatan 30 menit langsung di Samsung Galaxy A55.

### 4.2 Invarian Rilis Wajib (Tidak Boleh Diubah)
Perubahan apa pun pada rencana di bawah **wajib** mempertahankan perbaikan crash release AGP 9 `liboboe.so`:
- [`app/plugins/withOboeJniLibs.js`](../../app/plugins/withOboeJniLibs.js): pertahankan `extractOboeJniLibs` (`com.google.oboe:oboe:1.9.3@aar`), `android.sourceSets.main.jniLibs.srcDir(oboeJniLibsDir)`, `mergeDebugJniLibFolders` / `mergeReleaseJniLibFolders`, serta guard idempotensi `extractOboeJniLibs`. Jangan edit `app/android/` secara manual (CNG only).
- [`app/app.json`](../../app/app.json): pertahankan `minSdkVersion: 26` (`:42-44`), urutan array `plugins` (`react-native-audio-api` → `"./plugins/withOboeJniLibs"` → `expo-font` di `:65-75`), serta `runtimeVersion.policy: "fingerprint"` (`:121-123`). Perlu dicatat bahwa penambahan native dependency/backend baru akan mengubah fingerprint OTA dan menuntut EAS dev build baru.

---

## 5. Rencana Implementasi Bertahap

### Fase 1 — Perbaikan Cacat CV & Tes Regresi (Offline Core, 0 Risiko Build)
- **Target file:** [`app/src/lib/vision/ink.ts`](../../app/src/lib/vision/ink.ts), [`app/src/lib/vision/scene.ts`](../../app/src/lib/vision/scene.ts), [`app/src/lib/vision/vision.test.ts`](../../app/src/lib/vision/vision.test.ts).
- **Lingkup kerja (TDD):**
  1. Tulis test regresi di `vision.test.ts` untuk: (a) sumbu X pada kertas berbayang + gap pen-lift + tick terluar `3`/`4`; (b) 3 marker `X` pada kaki & puncak kurva dengan `textRects` menutupi masing-masing `X` serta token OCR `"4x"`.
  2. Terapkan `F1–F5` di `ink.ts` & `scene.ts` untuk keutuhan sumbu & ekstensi ke tick terluar.
  3. Terapkan `G1–G4` di `ink.ts` & `scene.ts` untuk proteksi tinta & deteksi marker `X`.
- **Kriteria selesai:** `bun test src` lulus 100% + uji foto sketsa nyata menunjukkan sumbu X menyentuh tick `4`, kaki parabola menapak, dan `P1/P2/P3` muncul konsisten.

### Fase 2 — Perbaikan Seam UI, Kontrak General-STEM & Adapter Cloud Opt-In (JS + Proxy, Tanpa Rebuild APK)
- **Target file:** [`app/src/lib/board.ts`](../../app/src/lib/board.ts), [`app/src/lib/vision/scene.ts`](../../app/src/lib/vision/scene.ts), [`app/src/lib/vlm.ts`](../../app/src/lib/vlm.ts), [`app/src/lib/prefs.ts`](../../app/src/lib/prefs.ts), [`app/src/app/settings.tsx`](../../app/src/app/settings.tsx), [`app/src/app/index.tsx`](../../app/src/app/index.tsx), [`app/src/app/board.tsx`](../../app/src/app/board.tsx), plus modul baru `app/src/lib/vision/cloud-enhancer.ts` & thin proxy endpoint.
- **Lingkup kerja:**
  1. Perbaiki copy phantom di `index.tsx:69-82` (hapus klaim LFM 2.5 VL; tampilkan status jujur untuk OCR + TTS/ASR offline, dan status opsional untuk pengayaan AI online).
  2. Perluas `Board["kind"]` / tambah `stemKind` (`3d_solid`, `2d_geometry`, `circuit`) di `board.ts` & `applyVlmRefinement` di `scene.ts` + mapping `box → shape` pada parser.
  3. Tambah `Prefs.onlineVision` + toggle di `settings.tsx` (default opt-in jelas; nonaktif saat offline).
  4. Buat `GeminiProxyEnhancer` dengan resize foto `≤768 px`, debounce/cooldown pada tombol `"Verifikasi ulang AI"`, timeout `8 s`, dan `announceForAccessibility` saat hasil AI tersedia.
- **Kriteria selesai:** uji foto papan 3D (kubus/limas), rangkaian listrik, flowchart, dan rumus menghasilkan `title`, `summaryId`, `insightsId`, dan jenis papan yang tepat dalam `≤5 s`, sementara mode pesawat tetap berjalan lancar tanpa error.

### Fase 3 — Penguatan Offline General-STEM & Benchmark Hardware A55 (Pasca-Demo / Native Build Terpisah)
- **Target file:** `app/package.json`, `app/src/lib/vision/` (classifier `.pte` via `useClassifier`), eksperimen terpisah di branch non-main.
- **Lingkup kerja:**
  1. Latih/ekspor classifier papan 7-kelas ringan (`≤10 MB` `.pte`) untuk `useClassifier` ExecuTorch agar eskalasi cloud hanya terjadi bila keyakinan lokal rendah.
  2. Jalankan benchmark terukur pada Samsung Galaxy A55 (`Exynos 1480 / Xclipse 530`):
     - `react-native-executorch` dengan `backends: ["xnnpack", "vulkan"]` (`+10.3 MB` APK, uji `PPOCRV6_SMALL` + classifier + VLM kecil selama 30 menit untuk throttling termal).
     - Opsional: evaluasi `react-native-litert-lm` (`Gemma 4 E2B`, `2.58 GB`) vs `estimateMemory()` di A55 sebelum memutuskan jalur full-offline VLM.
  3. Opsional: implementasikan deteksi quad kertas berbasiskan `closedShape` + `corners` (`shapes.ts`) untuk auto-crop perspektif ringan (`~10–20 ms`).

---

## 6. Sumber Primer & Item Belum Terverifikasi

### Sumber Primer
- **Gemini API — Models & Deprecations:** [Gemini 3.5 Flash-Lite](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite), [Gemini 2.5 Flash](https://aistudio.google.com/docs/models/gemini-2.5-flash), [Deprecations](https://aistudio.google.com/docs/deprecations), [Vertex 2.5 Flash](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/models/gemini/2-5-flash).
- **Gemini API — Thinking, Tokens, Structured Output, Security:** [Thinking Docs](https://aistudio.google.com/docs/thinking.md?generate-content=true), [Choosing a Model](https://aistudio.google.com/docs/choosing-a-model.md), [Understand & Count Tokens](https://aistudio.google.com/docs/tokens), [Pricing](https://ai.google.dev/gemini-api/docs/pricing), [Rate Limits](https://ai.google.dev/gemini-api/docs/rate-limits), [API Keys Best Practices](https://ai.google.dev/gemini-api/docs/api-key), [Firebase Structured Output](https://firebase.google.com/docs/ai-logic/generate-structured-output).
- **Benchmark Pembanding [sekunder]:** [Artificial Analysis — Gemini 3.5 Flash-Lite](https://artificialanalysis.ai/models/gemini-3-5-flash-lite).
- **`react-native-executorch` & ExecuTorch:** [Supported Models](https://docs.swmansion.com/react-native-executorch/docs/fundamentals/supported-models), [Native Libraries](https://docs.swmansion.com/react-native-executorch/docs/core-and-advanced/native-libraries), [Exporting Custom Models](https://docs.swmansion.com/react-native-executorch/docs/core-and-advanced/exporting-custom-models), [Inference & Memory Benchmarks](https://docs.swmansion.com/react-native-executorch/docs/0.10.0-legacy/benchmarks/inference-time), [ExecuTorch Vulkan Overview](https://github.com/pytorch/executorch/blob/main/backends/vulkan/vulkan-overview.md).
- **LiteRT-LM & Gemma 4:** [LiteRT-LM GitHub](https://github.com/google-ai-edge/LiteRT-LM), [LiteRT-LM Android Guide](https://developers.google.com/edge/litert-lm/android), [Gemma 4 Models](https://gemma.ai/models/gemma-4/), [`react-native-litert-lm` (npm)](https://www.npmjs.com/package/react-native-litert-lm).
- **`llama.rn` & `llama.cpp`:** [`llama.rn` GitHub](https://github.com/mybigday/llama.rn), [llama.cpp `mtmd` Docs](https://github.com/ggml-org/llama.cpp/blob/master/tools/mtmd/README.md), [Qualcomm Qwen3-VL-2B](https://huggingface.co/qualcomm/Qwen3-VL-2B-Instruct), [Issue #17351](https://github.com/ggml-org/llama.cpp/issues/17351), [Issue #356](https://github.com/mybigday/llama.rn/issues/356).
- **PaddleOCR & ONNX Runtime:** [PaddleOCR Releases (`PP-OCRv6`)](https://github.com/PaddlePaddle/PaddleOCR/releases), [ONNX Runtime React Native](https://onnxruntime.ai/docs/get-started/with-javascript/react-native.html).

### Item yang Wajib Diukur Langsung di Perangkat Target (`Galaxy A55`)
1. TTFT aktual `gemini-3.5-flash-lite` dengan `thinkingLevel: "minimal"` dan foto `≤768 px` dari jaringan Indonesia.
2. Stabilitas driver & kecepatan `react-native-executorch` Vulkan pada GPU **Xclipse 530** (serta profil termal selama 30 menit).
3. Kompatibilitas OpenCL `react-native-litert-lm` (`Gemma 4 E2B`) pada **Xclipse 530** dan waktu init aktualnya.
