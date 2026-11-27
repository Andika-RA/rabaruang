# RabaRuang: Technical Plan

**Status:** Draft, 10 Nov 2026. Implements `docs/product-definition.md`. Where the two disagree, the product definition wins.

## Decisions

1. **The board is read on the phone by small, specialised tools, not by one large AI model.** Students' phones are cheap, and the product definition forbids cloud AI.
2. **The finger follows real ink.** OpenCV finds the lines. AI only reads text. A wrong label is recoverable; a curve in the wrong place is not.
3. **Use what Android already ships** for speech-to-text, text-to-speech and TalkBack. This adds nothing to download and needs no upkeep from us.
4. **Read once, then explore.** The camera watches cheaply for a sharp, steady board, then reads it once. Exploring a read board costs no AI.
5. **Expo (dev build) plus one small Kotlin view.** See [Expo or Kotlin](#expo-or-kotlin).

## Expo or Kotlin

**Expo works**, with two conditions:

- Use a **development build** (`expo prebuild` / EAS Build), not Expo Go, because OpenCV, OCR and speech recognition are native modules.
- Write **one native Kotlin view** (`BoardView`) with the Expo Modules API, for the Raba canvas. It must do two things React Native cannot do well:
  - **Work with TalkBack on.** With TalkBack on, Android turns finger movement into hover events and swallows normal touches. Only a native view can read those hover events, and expose each label as a virtual accessibility node (`ExploreByTouchHelper`).
  - **Play the pitch tone with low latency.** The tone has to follow the finger, so it is generated natively (`AudioTrack`) instead of being sent across to JavaScript.

Everything else is TypeScript and existing libraries:

| Need | Library | Notes |
|---|---|---|
| Camera | `react-native-vision-camera` | Frame access for the "is the board steady and sharp" check |
| Image processing | `react-native-fast-opencv` | OpenCV C++ via JSI. Has `adaptiveThreshold`, `findContours`, `warpPerspective`, and works with VisionCamera |
| Text reading (OCR) | **A:** `react-native-executorch` OCR hook, or **B:** PP-OCRv5 mobile ONNX via `onnxruntime-react-native` | Picked by kill test 2. A is ready-made; B is smaller and reads handwriting better on paper, but we write its pre- and post-processing |
| Speech to text | `expo-speech-recognition` | Android `SpeechRecognizer`: `requiresOnDeviceRecognition`, `continuous`, `contextualStrings`, `getSupportedLocales`, `androidTriggerOfflineModelDownload` |
| Saved boards | `expo-file-system` (JSON files) | No database needed |
| Raba canvas | Our `BoardView` (Kotlin) | About 200–300 lines |

**When to pick pure Kotlin instead:** if nobody on the team has written React Native but someone knows Kotlin. The architecture below stays the same; only the libraries change (CameraX, OpenCV Android SDK, ONNX Runtime Android, `SpeechRecognizer`). Do not mix the two.

## Architecture

```
               ┌──────────── RABA: read once ────────────┐
camera frames ─▶ 1. Board finder (OpenCV, every ~0.5 s)    │
                 │    board corners found + sharp + steady │
                 ▼                                         │
               2. Flatten + clean (warpPerspective,        │
                  adaptiveThreshold)                       │
                 ├──▶ 3. Ink → shapes (OpenCV contours)    │
                 └──▶ 4. Text → labels (OCR)               │
                       ▼                                   │
               5. Assemble rules (TypeScript) ─▶ BoardScene JSON
               └───────────────────────────────────────────┘
                                   │
          ┌────────────────────────┴───────────────────────┐
          ▼                                                ▼
   RABA: BoardView (Kotlin)                      SOROT: captions + marker
   touch/hover → tone, vibration,               mic → Android on-device ASR (id-ID)
   label spoken via TalkBack                    transcript → match labels/keywords
                                                → highlight mark on BoardView
```

`BoardScene` keeps the shape that `legacy/web-prototype/gemini.js` already asks Gemini for (`found`, `kind`, `title`, `summary`, `uncertain`, `lines[]`, `marks[]` with `keywords`). The web prototype's board logic in `legacy/web-prototype/board.js` can be ported instead of rewritten.

## Raba pipeline in detail

1. **Board finder.** Downscale the frame to about 640 px. Find the largest four-sided contour. Check sharpness (variance of the Laplacian) and that the corners stay put for about 1 s. Then capture one full-resolution photo. Status shown and announced: *mencari papan → membaca → siap*.
2. **Flatten and clean.** `warpPerspective` to a front-on view. `adaptiveThreshold` turns ink into a black-and-white mask and handles glare and uneven light. A morphological close joins broken strokes.
3. **Ink → shapes.** Split the mask into connected strokes:
   - Closed, roughly rectangular contour → **box**.
   - Long straight line (`approxPolyDP` gives 2 points) → **line**. Two long, near-perpendicular lines that cross → **axes**.
   - Line ending in a small V → **arrow** (direction from the head).
   - Everything else that is long and thin → **curve**, simplified to 12–30 points along its centre.
   - Text-sized blobs → sent to step 4, not treated as shapes.
4. **Text → labels.** Run OCR on the flattened photo. Keep each word's box and confidence. Low-confidence words become *"label tidak terbaca"*, never a guess.
5. **Assemble rules** (pure TypeScript, unit-tested):
   - Attach each label to the nearest shape (inside a box, or close to a point or curve).
   - **Graph:** axes found → each curve's points get a spoken direction (*naik, turun, puncak*) from its shape.
   - **Flowchart:** boxes joined by arrows → ordered steps and branches.
   - **Tree:** boxes joined by lines, laid out top to bottom → parent and child.
   - Set `kind` from what was found; if nothing fits, `found: false` and a hint to move the phone.
   - **Summary** from a fixed sentence pattern: *"Grafik. Dua sumbu, satu kurva. Label: A, B, puncak di titik B."*
   - `keywords` for Sorot come from label text plus a fixed word list per element type (*sumbu x, kurva, puncak, panah, kotak*).

**Formulas and architecture diagrams** come after graphs, flowcharts and trees work. A formula needs a separate model that reads math and outputs LaTeX (candidate: PP-FormulaNet-S, about 224 MB, optional download), plus our own rules that speak LaTeX in Indonesian. Do not start this before the kill tests pass.

## Raba interaction (`BoardView`)

- **One speech voice at a time.** If TalkBack is on, labels are spoken through TalkBack (virtual nodes and announcements). If it is off, the app speaks with Android TTS. This fixes the two-voices clash the dossier found in the web prototype.
- **Tone:** pitch follows the height of the curve under the finger; silence off the ink. Generated natively for low latency.
- **Vibration:** a short pulse when the finger crosses a line or enters a box.
- **Step-through:** swipe moves element by element (axis → curve → points), so the user does not have to search the whole screen.
- **Board stays put.** A new reading is offered (*"Papan berubah. Ketuk dua kali untuk memperbarui."*), never swapped in under the finger.

## Sorot pipeline in detail

1. **Setup (online, once).** `getSupportedLocales()`: if `id-ID` is not in `installedLocales`, call `androidTriggerOfflineModelDownload({ locale: "id-ID" })`. Then test in airplane mode and tell the user whether offline captions work on this phone. **Never start captions while `id-ID` is missing from `installedLocales`:** `requiresOnDeviceRecognition` only applies where the phone supports it, so starting anyway could send audio to Google's cloud.
2. **Captions.** `start({ lang: "id-ID", requiresOnDeviceRecognition: true, continuous: true, interimResults: true, contextualStrings: <board labels> })`. Passing the board's labels as `contextualStrings` should help the recognizer catch words like "titik B" (to be measured). Show words as they arrive, in a fixed caption area that does not jump.
3. **Marker.** Take the last few words of the transcript, normalise them (lowercase, numbers as digits), and match against each mark's label and `keywords`, allowing one-letter mistakes for short labels. Highlight only on a clear match. "ini" or "itu" on its own → caption only, no marker.
4. **No audio is stored.** Only the text stays, and only if the user saves it.

**Phone limits:** continuous offline recognition and the model download need **Android 13 or newer**. On older phones the app says captions are not available offline instead of failing silently.

## Reference phones

- Samsung Galaxy A55, 8 GB (already in the product definition).
- **Add one cheap phone**: 4 GB RAM, Android 13+, typical of what students own. Every speed and memory claim is measured on it.

## Kill tests (before any app code)

| # | Question | How | Pass means |
|---|---|---|---|
| 1 | Does offline Indonesian speech recognition exist and work on a cheap phone? | Airplane mode, Gboard voice typing in Indonesian, a recorded lecture clip with STEM terms | Most words right, captions usable, words arrive within about 2 s |
| 2 | Can small OCR read handwritten board labels? | Laptop: PP-OCRv5 mobile and EasyOCR (the engine the ExecuTorch OCR hook packages) on 10 real board photos | Most labels read; this picks OCR option A or B |
| 3 | Does OpenCV find the lines and boxes? | Laptop: steps 1–3 above on the same 10 photos, drawn back over the photo | Axes, curves, boxes and arrows land on the ink |

If test 2 fails badly, then consider PaddleOCR-VL (0.9B) for 8 GB phones only. If test 1 fails, Sorot needs a shipped speech model (Whisper fine-tuned for Indonesian), which is slower and heavier. Decide then, not now.

Photos must be taken with permission, as the product definition requires.

## Milestones

| Dates | Goal | Done when |
|---|---|---|
| 10–16 Nov | Kill tests 1–3; collect 20 board photos per category (graph, flowchart, tree) with permission | Test results written up; OCR option chosen |
| 17–23 Nov | Expo dev build skeleton. **Sorot end-to-end offline**: setup check, captions, marker on a saved board | Works in airplane mode on the cheap phone |
| 24–30 Nov | **Raba for graphs**: board finder → OpenCV → OCR → `BoardScene` → `BoardView` with tone and TalkBack. Record the semifinal video; write the proposal's Technical Design section | **30 Nov: proposal + 2-minute video submitted** |
| 1–7 Dec | Flowchart and tree rules. First sessions with blind and Deaf students | Findings and failures written down |
| 7–16 Dec | Fix what user tests found. Save and delete boards. "Board changed" flow. Final Day task list | Repo, setup instructions, and local demo fallback ready |
| 16 Dec, Final Day | 2–3 substantive tasks, e.g. formula reading, step-through navigation polish, low-light handling | Recorded in the README at cutoff |

## How we test

- **Unit tests** (TypeScript) for the assemble rules and the Sorot matcher, using saved contour and OCR output as fixtures. These are the parts with logic of our own.
- **Accuracy set:** 20 labelled photos per category. For each, record how many labels were found, whether they sit on the right element, and whether any line is wrong. Run it after each pipeline change.
- **Device checklist, every build:** airplane mode on; read a new board; caption new speech; TalkBack on throughout; time to read a board; battery and heat over a 30-minute session on the cheap phone.
- **User sessions** with blind and Deaf students, judged on the tasks in the product definition's "Bukti keberhasilan". Failures are reported, not hidden.

## What happens to the web prototype

It stays online as a sample demo for judges, with samples clearly labelled. Its Gemini path is not part of the product, because the product definition rules out cloud AI. It is not ported.

## Open risks

- Handwriting on real boards may be too messy for small OCR (kill test 2).
- Some cheap phones may lack the offline Indonesian speech pack (kill test 1).
- Curves crossing labels or each other may confuse the shape rules; start with clean examples and widen.
- TalkBack hover behaviour can differ between Samsung and other Android builds; test on both reference phones early.
