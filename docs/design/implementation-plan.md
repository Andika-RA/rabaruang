# RabaRuang Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the approved redesign in the Expo app: new design system, one-mode-at-a-time navigation, all 31 designed states, and a native Raba canvas so the tone and labels work with TalkBack on.

**Architecture:** Theme tokens and components live in `app/src/ui/`, with icons as `react-native-svg` components copied from the Figma/mocks. Routes split by mode: home → session (camera aims full screen, then shows Raba or Sorot over a camera that stays mounted behind the screen for monitoring). The camera loop in `live.tsx` moves unchanged into a hook. A local Expo module (`app/modules/raba-touch`, Kotlin) overlays the drawn canvas: it hit-tests touch and TalkBack hover natively, exposes each board part as an `ExploreByTouchHelper` virtual node, and sends `onExplore` events to JS, which keeps playing the tone through the existing `sound.ts`.

**Tech Stack:** Expo SDK 58, React Native 0.88, expo-router, react-native-svg, expo-font config plugin with `@expo-google-fonts/plus-jakarta-sans` and `@expo-google-fonts/atkinson-hyperlegible-next`, Expo Modules API (Kotlin), bun test.

**Spec:** [redesign.md](redesign.md), screens in [Figma](https://www.figma.com/design/8OzhziFSb8QS3GVkzKyNOU) and [mock/](mock/). Research: [../research/accessible-design.md](../research/accessible-design.md).

## Revision after council round 1 (Claude Opus 6/10, Gemini 6/10)

Both reviewers: the architecture is right, the sequencing is wrong for a 30 Nov video. Nothing is dropped; the work is split into two phases.

**Phase A — video-critical, restyle in place (28 Nov), APK on the A55 the same night.** Keep the camera loop in `live.tsx` and `BoardView` in `board.tsx` (proven on the A55) and restyle them instead of moving them:

1. A1: dark tokens, fonts through `android.fonts` `fontDefinitions` (a flat path list would fall back to Roboto), icons, Button / IconButton / Chip / TopBar / ReadoutCard / CameraStatus.
2. A2: home P1/06 picks the mode → `/live?mode=raba|sorot`; tabs removed; the Hasil content moves to a plain `/dev` route; app name "RabaRuang".
3. A3: aiming P1/01. Progress is indeterminate (reading has no progress events). Frame guide is teal only when `aim` is `siap`/`membaca`. "Ambil sekarang" forces a read of the next frame, or it is not shown. Once a board is read, the camera keeps today's 72×96 size but sits behind the screen with `pointerEvents="none"` and `importantForAccessibility="no-hide-descendants"`.
4. A4: Raba P1/02–04. Dark vector canvas from board data, an explicit `uncertain` flag on marks (not the string check), readout card, ◀ Ringkasan ▶ stepping through `canvasNodes` order. TalkBack keeps the JS spots, sorted axes → curve → marks left-to-right, each ≥ 48 dp. App `speak()` is skipped while a screen reader is on. "Foto ulang" re-reads the whole board; no "bagian ini".
5. A5: Sorot P1/05 + P2/07. `matchSentence` also returns the matched phrase so the caption underlines it; vague words get a plain grey underline. Interim text is grey, not italic.
6. A6: release APK; Praffi checks the 5 video beats offline on the A55.

**Round 2 (Claude Opus 7.5/10, Gemini 8/10) — applied to Phase A:**

- Cut: "Ambil sekarang", "Foto ulang", ◀ ▶ stepping, and the `/dev` route. The video beats use none of them, and a button that does not work would make the video dishonest. Only "Ringkasan" stays in Raba.
- `?mode=` sets both `live.tsx`'s `mode` ref and `BoardView`'s mode, so Sorot never speaks aiming hints or summaries into its own microphone.
- Automatic speech (board summary, "Papan berubah") is skipped while TalkBack is on. Aiming hints still speak. A tapped "Ringkasan" uses `announceForAccessibility`. `sound.ts` itself does not change.
- The camera keeps the same parent in the tree. Moving it behind the UI is a style change only, so it never remounts.
- TalkBack spots: one spot per line, marks rendered last so B sits on top of the curve near the peak. That order is on purpose.
- `RabaLayer` passes the finger's x/y to the canvas for the teal point. Sorot swaps the yellow highlight and the `showInk` boxes for the teal ring + letter tag, and the ink switch goes.
- Offline setup (speech pack download, voice check) stays reachable from home.
- Tests: `matchSentence` returns the matched phrase; the `uncertain` flag is set without changing `boardShape`. Run `tsc` and `bun test` before the APK.
- Rollback: tag `v0.1-prototype` on the commit before Phase A. Check fonts and the hidden camera on the A55 with the first build, not at the end. Record with a still board (auto-apply is still on), and test the staged drawings for beats 3 and 5 on the A55 first.

**Status 28 Nov:** Phase A done (`6cf3ee2`, APK `rabaruang-redesign.apk`). Phase B done in code and on the emulator (`37efcef`):
- native canvas (accessibility tree shows the axes, the curve and A/B/C in order)
- held board updates with "Nanti" remembered
- settings, the light theme, the developer menu, the tutorial, and caption history
- 200% text checked on home and Raba

Still open, and only checkable on the A55: TalkBack focus and the tone while hovering, the camera and OCR paths, and Sorot. The emulator's injected swipes don't drive TalkBack. The setup checklist stays as the expandable home banner instead of a separate screen.

**Phase B — right after the video:** Task 6 native canvas (no `accessibility*` props on the native view, `invalidateRoot()` on node changes, A55-only verification), the explicit "Muat papan baru" flow (remember dismissed board shapes, keep auto-apply in Sorot, `forget()` dropped photos), setup checklist, permission explainer, settings + light theme + prefs, tutorial, remaining P2 states, caption scroll-back, the `useBoardSession` move, and the 200% pass. Tasks 1–9 below stay the reference for Phase B.

## Global Constraints

- Colours, radii, type and component specs exactly as `redesign.md` → Design system (navy `#0F172A`, blue `#2563EB`, teal `#14B8A6`, etc.). Banned as text: blue `#2563EB` on navy, teal `#14B8A6` on white.
- Theme follows the system; override in settings (System / Gelap / Terang). Camera screens always dark.
- Touch targets ≥ 48 dp (buttons 52 dp). Text in `sp` via `fontSize`, `allowFontScaling` stays on; layouts must hold at 200% font scale.
- Fonts: Plus Jakarta Sans (UI) 500/600/700; Atkinson Hyperlegible Next (captions, readouts, graph labels) 500/700. Embedded at build, no runtime load.
- No emoji, no icon library. Icons from `docs/design/mock/all.template.html` symbols.
- Pulses: one ping every 2 s, only while a process runs; off when `AccessibilityInfo.isReduceMotionEnabled()`.
- Offline rules unchanged: no network calls, frames deleted after checks, nothing new leaves the phone.
- The board under the finger never changes; a new board waits for "Muat papan baru" (design state P2/05). This replaces today's auto-apply on finger lift.
- All UI copy in Bahasa Indonesia as in the mocks; code, comments and commits in English.
- Never edit `android/` by hand; native config through `app.json` and the local module.

## Review Focus

1. **TalkBack on, finger sliding on the canvas:** focus moves A → B → C by touch and by swipe, the tone still plays, and TalkBack speech is not cut off by `speak()` (app speech is muted while TalkBack is on). Task 6 test + device check.
2. **Board changes while exploring:** the canvas keeps the old board until the student taps "Muat papan baru"; "Nanti" keeps it. Task 5 test `pendingBoard keeps current until accepted`.
3. **Captions while scrolled back:** new final lines arrive while the student reads history; the view does not jump, and the pill counts unseen lines. Task 7 test `captionLog counts unseen lines`.
4. **200% font scale and long Indonesian strings** ("Bahasa Indonesia offline belum terpasang", "Foto ulang bagian ini"): no clipping; checked on the emulator with font scale 2.0 in Task 9.
5. **Missing setup at launch** (OCR model still downloading, no speech pack, no voice): home shows the amber banner and the modes still open with a clear notice, not a crash. Task 4 test `setupStatus counts missing items`.

---

### Task 1: Theme, fonts and prefs

**Files:**
- Create: `app/src/ui/theme.ts`, `app/src/ui/theme.test.ts`, `app/src/lib/prefs.ts`, `app/src/lib/prefs.test.ts`
- Modify: `app/app.json` (expo-font plugin, `userInterfaceStyle: "automatic"`), `app/package.json` (font packages via `bunx expo install`)

**Interfaces — Produces:**
- `tokens: Record<"dark" | "light", Tokens>` with keys `bg, recess, surface, fill, line, lineStrong, text1..text4, primary, primaryRing, primaryText, onPrimary, point, pointText, chipTealBg, chipTealRing, chipTealText, warn, warnText, warnBg, warnRing, dangerText, dangerBg, dangerRing, graphAxis, graphGrid, graphCurve, graphGlow, labelBg, labelRing, talkback` (values = Figma variables).
- `useTheme(): { t: Tokens; scheme: "dark" | "light" }` reading `prefs.theme` + `useColorScheme()`; when Android high-contrast text is on (`AccessibilityInfo.isHighTextContrastEnabled()`), `line`/`lineStrong` become solid `text3` (Linear's Increase Contrast pattern).
- `font = { ui: "Plus Jakarta Sans", read: "Atkinson Hyperlegible Next" }` and `type` presets mirroring the Figma text styles.
- `Prefs = { mode: "raba" | "sorot" | null; theme: "system" | "dark" | "light"; captionSize: number; tone: boolean; vibrate: boolean; autoSummary: boolean; tutorialSeen: boolean }`, `loadPrefs(): Prefs`, `savePrefs(p: Partial<Prefs>): Prefs`, `usePrefs(): [Prefs, (p: Partial<Prefs>) => void]` (JSON file in `Paths.document`).

- [ ] **Step 1: Write failing tests**
  - `theme.test.ts`: `contrast(tokens.dark.text1, tokens.dark.bg) >= 7`, `contrast(tokens.light.pointText, tokens.light.surface) >= 4.5`, `contrast(tokens.dark.onPrimary, tokens.dark.primary) >= 4.5`, and every key exists in both schemes.
  - `prefs.test.ts`: `parsePrefs("{bad")` returns defaults; `parsePrefs('{"captionSize":99}')` clamps to 48; unknown keys dropped.
- [ ] **Step 2:** `bun test src/ui src/lib/prefs.test.ts` → FAIL.
- [ ] **Step 3:** Implement `theme.ts` (with an exported `contrast(a, b)` WCAG helper), `prefs.ts` (pure `parsePrefs` + file IO wrappers), fonts in `app.json`.
- [ ] **Step 4:** Tests pass; `bunx tsc --noEmit`.
- [ ] **Step 5:** Commit `feat(app): theme tokens, embedded fonts and saved preferences`.

### Task 2: Icons and core components

**Files:** Create `app/src/ui/icons.tsx`, `app/src/ui/components.tsx` (Button, IconButton, Chip, TopBar, ReadoutCard, CameraStatus, Card, ListRow, Toggle, Segmented, Banner), `app/src/ui/Pulse.tsx`.

**Interfaces — Produces:**
- `Icon({ name: IconName; size?: number; color?: string })`, `IconName` = the 23 Figma icon names; `Logo({ on: "dark" | "light"; size })` from the vector logo (tile `#1E293B` on dark).
- `Button({ type: "primary" | "secondary" | "warn" | "danger" | "ghost" | "white"; label?: string; icon?: IconName; trailing?: IconName; square?: boolean; onPress; disabled?; accessibilityLabel? })`
- `Chip({ kind: "tealPulse" | "tealStill" | "amber" | "red" | "neutral" | "off"; label: string; icon?: IconName })`, announced via `accessibilityLiveRegion="polite"` when its label changes.
- `TopBar({ title; subtitle?; chip?: ChipProps; onBack? })`, `ReadoutCard({ tone: "default" | "warn" | "teal" | "danger"; kicker; value; detail?; icon? })`, `CameraStatus({ tone: "active" | "hint" | "warn"; kicker; title; detail; progress? })`.

- [ ] **Step 1:** Port components 1:1 from the mocks/Figma specs. Press feedback: scale 0.97 / 160 ms (RN `Animated`), off with reduced motion.
- [ ] **Step 2:** Add a dev-only `/gallery` route rendering every component in both themes.
- [ ] **Step 3: Verify** on the Pixel_9 emulator: screenshot `/gallery` dark + light, compare with Figma "Design system" page.
- [ ] **Step 4:** `bunx tsc --noEmit && bunx eslint src`; commit `feat(app): design system components and in-house icons`.

### Task 3: App shell and navigation

**Files:** Modify `app/src/app/_layout.tsx`; create `app/src/app/index.tsx` (rewrite), `app/src/app/setup.tsx`, `app/src/app/session.tsx`, `app/src/app/settings.tsx`, `app/src/app/dev.tsx`, `app/src/app/tutorial.tsx`, `app/src/lib/ocr.tsx` (OCR provider lifted from the old home). Delete `app/src/app/board.tsx`, `app/src/app/live.tsx` after Task 5 moves their logic.

**Interfaces:**
- `OcrProvider` + `useOcr(): { ready: boolean; progress: number; error: string | null }`; still calls `setRecognizer`.
- Routes: `/` home, `/setup`, `/session?mode=raba|sorot`, `/settings`, `/dev`, `/tutorial`.
- Home: when `prefs.mode` is set and the app was just launched, push `/session?mode=<mode>` once (back returns home).

- [ ] **Step 1:** Stack with `headerShown: false`, status bar style from theme.
- [ ] **Step 2:** Home (P1/06, P2/12), settings (P3/04), dev menu (P3/05, the old "Hasil" content + timings), tutorial (P3/01–03, shown once before the first Raba session).
- [ ] **Step 3: Verify** on emulator: home → settings → back; theme override switches instantly; dev menu reachable from settings by long-pressing the version row.
- [ ] **Step 4:** Commit `feat(app): mode-first navigation with settings, developer menu and tutorial`.

### Task 4: Offline setup and permissions

**Files:** Create `app/src/lib/setup.ts`, `app/src/lib/setup.test.ts`; modify `setup.tsx`, `session.tsx`.

**Interfaces:** `SetupItem = { id: "ocr" | "voice" | "speech"; state: "ready" | "downloading" | "missing" | "unsupported"; progress?: number; detail: string }`, `setupStatus(items: SetupItem[], mode: "raba" | "sorot"): { done: number; total: number; blocking: SetupItem[] }` (Raba needs ocr + voice, Sorot needs ocr + speech).

- [ ] **Step 1: Failing test** `setupStatus counts missing items`: Raba with voice missing → `{ done: 1, total: 2, blocking: [voice] }`; Sorot ignores voice.
- [ ] **Step 2:** Implement; setup screen P2/13–14 with existing `checkOffline`, `downloadIndonesian`, `findIndonesianVoice`, OCR progress; announce progress at 25/50/75/100%.
- [ ] **Step 3:** Camera permission screen P2/15 shown in session before `requestPermission`; microphone asked only when Sorot starts captions.
- [ ] **Step 4:** Tests pass; commit `feat(app): offline setup checklist and permission explainer`.

### Task 5: Session — camera aiming, monitoring and pending boards

**Files:** Create `app/src/lib/useBoardSession.ts` (the loop from `live.tsx`, logic unchanged except applying boards), `app/src/lib/pending.ts`, `app/src/lib/pending.test.ts`, `app/src/screens/CameraAim.tsx`; modify `session.tsx`.

**Interfaces:**
- `useBoardSession(mode): { phase: "aiming" | "board"; aim: Aim; watch: Watch; reading: Reading | null; pending: Reading | null; accept(): void; dismiss(): void; numbers: string; error: string; setTouching(b: boolean): void; cameraRef; onCameraReady }`
- `pendingBoard(state, event)` reducer: events `read-different`, `accept`, `dismiss`; `current` changes only on `accept`.

- [ ] **Step 1: Failing test** `pendingBoard keeps current until accepted`: after `read-different`, `current` is the old board and `pending` the new one; `dismiss` clears pending; `accept` swaps.
- [ ] **Step 2:** Move the loop; replace `offer()`/auto-apply with the reducer. Camera stays mounted full screen behind the Raba/Sorot UI (`StyleSheet.absoluteFill`, covered by an opaque screen) so monitoring keeps working.
- [ ] **Step 3:** CameraAim UI = P1/01, P2/01–03 (frame guide white until `siap`, teal when found; CameraStatus tones). Tester numbers move to the dev menu.
- [ ] **Step 4:** Tests pass; commit `feat(app): camera session holds a new board until the student loads it`.

### Task 6: Native Raba canvas (`raba-touch` Expo module)

**Files:** Create via `bunx create-expo-module --local raba-touch`: `app/modules/raba-touch/android/src/main/java/expo/modules/rabatouch/RabaTouchModule.kt`, `RabaTouchView.kt`, `app/modules/raba-touch/index.ts`; create `app/src/screens/RabaCanvas.tsx` (SVG drawing per Figma `RabaCanvas`), `app/src/lib/canvas-nodes.ts`, `app/src/lib/canvas-nodes.test.ts`.

**Interfaces:**
- JS → native prop `nodes: { id: string; label: string; kind: "line" | "mark"; points?: number[]; x?: number; y?: number; w?: number; h?: number }[]` in dp, `tolerance: number` (25 dp ≈ 4 mm).
- Native → JS event `onExplore({ id: string | null; x: number; y: number; source: "touch" | "hover" })` and `onTouching({ down: boolean })`.
- Native: `ExploreByTouchHelper` subclass; virtual view ids = node index; order = `canvasNodes()` order; `onHoverEvent` → helper `dispatchHoverEvent` **and** emit `onExplore`; plain touch when TalkBack is off → emit only.
- `canvasNodes(view: View): Node[]` in TS: axes, curves, then marks left-to-right (swipe order: axes → curve → A → B → C), labels from `spokenOf`.

- [ ] **Step 1: Failing test** `canvasNodes orders axes, curves, then marks left to right` and `uses the spoken label for marks`.
- [ ] **Step 2:** Implement `canvasNodes`; Kotlin view + helper (~250 lines); JS wrapper `RabaTouch` with `requireNativeView`.
- [ ] **Step 3:** `RabaCanvas.tsx` draws grid, axes, curve glow + line, labelled points, uncertain dashed box, finger point (teal + white ring + halo), TalkBack state is the system's own focus box. `onExplore` → `playTone`/`buzz`/`say` as today; with TalkBack on, labels are spoken by TalkBack only.
- [ ] **Step 4: Verify** `bunx expo prebuild --platform android && bunx expo run:android` on the emulator: slide → tone; enable TalkBack (emulator Accessibility settings) → focus box follows finger, swipe right walks the order, tone still plays.
- [ ] **Step 5:** Commit `feat(app): native Raba canvas keeps the tone and labels working with TalkBack`.

### Task 7: Raba and Sorot screens

**Files:** Create `app/src/screens/RabaScreen.tsx`, `app/src/screens/SorotScreen.tsx`, `app/src/screens/BoardPhoto.tsx` (photo + teal ring + letter tag), `app/src/lib/captions-log.ts`, `app/src/lib/captions-log.test.ts`.

**Interfaces:** `captionLog` reducer: `{ lines: string[]; interim: string; pinned: boolean; unseen: number }` with events `final`, `interim`, `scroll-up`, `back-to-live`; keeps last 50 lines.

- [ ] **Step 1: Failing test** `captionLog counts unseen lines` (pinned + 3 finals → unseen 3; back-to-live → 0).
- [ ] **Step 2:** Raba = P1/02–04, P2/04–06 (readout card says what is under the finger; Ringkasan replays summary; ◀ ▶ step through `canvasNodes` and speak each). Sorot = P1/05, P2/07–11 (3 roll-up lines, interim italic, named part underlined teal + ring on photo, vague → dotted underline only, mic chip states, error and missing-pack cards).
- [ ] **Step 3:** Caption size from prefs (20–48, default 28).
- [ ] **Step 4:** Tests pass; commit `feat(app): redesigned Raba and Sorot screens`.

### Task 8: Remove old UI

- [ ] Delete `src/components/ui.tsx`, `src/components/BoardCanvas.tsx`, old `board.tsx`/`live.tsx`; `bunx tsc --noEmit && bunx eslint src && bun test src` all pass; commit `refactor(app): drop the prototype UI`.

### Task 9: Device verification and release build

- [ ] Emulator pass over all 31 states (dark, light, font scale 2.0); screenshots saved to `docs/design/screenshots/`.
- [ ] Release APK per `app/README.md`; Praffi installs on the Galaxy A55 and checks: TalkBack on Raba, offline mode, Sorot highlight "titik B", "bagian ini" no highlight.
- [ ] Update `app/README.md` test table for the new screens.
