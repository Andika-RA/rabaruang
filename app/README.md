# RabaRuang app prototype

A throwaway Android prototype that tests [docs/technical-plan.md](../docs/technical-plan.md): can a phone read a new board photo and make Indonesian captions **with no internet and no cloud AI**?

| Part | How | AI? |
|---|---|---|
| Read text on the board | PP-OCRv6 small via `react-native-executorch`, on the phone | Yes, 24 MB model, downloaded once |
| Find the board, axes, curves, lines, shapes | Plain image processing in TypeScript (`src/lib/vision/ink.ts`, `shapes.ts`) | No |
| Build the board and summary | Fixed rules (`src/lib/vision/scene.ts`) | No |
| Captions | Android's on-device speech recognizer, Indonesian pack | Yes, Google's, part of Android |
| Mark what the lecturer names | Word matching (`src/lib/board.ts`) | No |

## Install on a phone

1. Copy `rabaruang-uji.apk` to an Android phone (64-bit, Android 8 or newer; captions need Android 13+).
2. Open it and allow "install unknown apps".
3. **With internet on**, open the app once and wait for "Model baca tulisan siap". If captions show "belum terpasang", tap **Unduh bahasa Indonesia offline**.
4. Turn on **airplane mode**. Everything below must still work.

## What to test (write the results down, failures too)

| # | Do this, in airplane mode | Write down |
|---|---|---|
| 0 | Tap **Mulai sesi kamera (pantau papan)** and point the phone at a board. Don't press anything | Seconds until it reads by itself. Do the spoken hints ("Tahan ponsel diam", "Gambar buram") match what you did? Note the *tajam / tinta / gerak* numbers when it reads too early or never reads |
| 1 | Photograph a real handwritten graph on a board (axes, one curve, a few labels) | Total seconds (tab **Hasil**). Did blue/orange lines land on the ink? Which labels were read right? |
| 2 | Same with a flowchart, a tree, and a formula | Same. Expect flowcharts and trees to be weaker; formulas are not handled yet |
| 3 | Tab **Raba**, eyes closed: slide a finger over the curve | Can you tell its shape from the tone? Are labels spoken at the right place? |
| 4 | Tab **Raba** with TalkBack on | Can you find each label by touch? (Tone is off with TalkBack in this version) |
| 5 | Tab **Sorot**: start captions, read a lecture sentence aloud ("lalu naik sampai titik B") | Are the words right? Lag in seconds? Is the right part highlighted? |
| 6 | Say "perhatikan bagian ini" | Must show the caption with **no** highlight |
| 7 | Use for 30 minutes on the cheapest phone you have | Battery drop, heat |

Record the phone model, RAM and Android version for every result.

## Test boards without drawing

`e2e/boards.html` draws 31 hand-drawn-looking boards: graphs (one with a numbered scale on its axis), the shapes taught in school, a flowchart, text, a chalkboard, an empty board. Each has the exact summary it must give. Open it full screen (Chrome: `--kiosk`) on a monitor, point a running live session at it, and step through boards with the arrow keys or `#n` in the URL. Turn on Do Not Disturb first: a notification on the monitor is read as part of the board.

## Build

```bash
bun install
bun test src          # logic tests
bunx tsc --noEmit
bunx eslint src
bunx expo prebuild --platform android
cd android && JAVA_HOME=$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home \
  ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
# APK: android/app/build/outputs/apk/release/app-release.apk
```

The release build is signed with the debug key. Fine for sideloading to testers, not for the Play Store.

## Known limits of this prototype

- The camera session checks a frame about every 2 s, and none while a finger is on the board (the phone stays cooler). It reads the board once the picture is sharp and still, then keeps watching while the student explores. When the amount of ink changes, or the ink moves to other places (a drawing erased and redrawn as something else), or every 30 s, it reads the board again. A different board replaces the current one once the next frame shows the board still as photographed, or after two readings in a row agree (a reading takes about 5–6 s on a Galaxy A55, so a change shows in about 15–25 s). It never changes under a finger: it waits until the finger lifts, then says "Papan berubah." and the new summary. If the board is out of view for 3 s, the phone says changes are not being watched. Frames are deleted right after each check.
- Re-reading costs battery: each reading runs the text model, a few seconds of CPU.
- The live thresholds (`LIMITS` in `src/lib/vision/frame.ts`) are first guesses. Tune them from the numbers shown on screen.
- No perspective correction: point the phone at the board straight on.
- The board is what the camera is aimed at: the area of board colour around the middle of the view. Ink outside it (a wall, a desk, a monitor bezel) is ignored, and whether ink is darker or lighter than the board is decided by which stands out more, so whiteboards, blackboards and dark-mode screens all read.
- Curves are traced left to right or top to bottom, whichever crosses them once. A curve that folds back both ways (an "S" lying on its side) is still traced badly; a closed one is named as a shape.
- Closed shapes are named by their corners: lingkaran, elips, the triangles, persegi, persegi panjang, jajar genjang, belah ketupat, trapesium, layang-layang, segi lima to segi delapan, bintang. Very small (under ~7% of the view) and very wobbly drawings can get the wrong name. A curve that leaves the axis crossing steeper than about 64 degrees can hide the y axis.
- With axes found, lines and strokes entirely outside the graph are ignored as noise (board frame, monitor bezel). Photographing a screen adds moire; thin faint stripes are dropped, but expect a stray line now and then.
- Arrows are not recognised as arrows yet. Shapes with small gaps at the corners are closed; bigger gaps are not.
- A change to the writing alone (same drawing) does not replace the board: a misread word must not count as a new board.
- With TalkBack on, labels are reachable but the pitch tone is not (needs the native Kotlin view from the plan).
- No saving. Each new photo replaces the last.
