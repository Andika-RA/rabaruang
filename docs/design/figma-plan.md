# RabaRuang Figma Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the full RabaRuang redesign in one Figma file: a design system (variables, text styles, icons, logo, components), then all 9 screens (about 22 states) as instances of it.

**Architecture:** One Figma design file with two pages: "Design system" and "Screens". Colour tokens are Figma variables with Dark and Light modes. Screens are built only from component instances, so a change made once propagates everywhere. The approved HTML mocks are the visual reference.

**Tech Stack:** Figma MCP (`create_new_file`, `create_session`, `use_figma`, `get_screenshot`, `get_variable_defs`, `get_metadata`). The `/figma-use` skill is loaded before any `use_figma` call. Fonts are Plus Jakarta Sans and Atkinson Hyperlegible Next (Google Fonts, available in Figma).

**Spec:** [redesign.md](redesign.md). Visual reference: [mock/rough-mock-v2.html](mock/rough-mock-v2.html) (screens, icon SVG paths, logo geometry), [mock/home.html](mock/home.html) (home option A), [mock/chip.html](mock/chip.html) (chip option A).

**Status:** done 2026-11-28. Result: [RabaRuang — Redesign](https://www.figma.com/design/8OzhziFSb8QS3GVkzKyNOU) (31 frames on the "Screens" page).

## Global Constraints

- File: "RabaRuang — Redesign", plan `team::1651666733286428544` (Praffi Ramadhani's team).
- Frame size: 360×800 (Android compact). 16px side gutter.
- Colours: navy `#0F172A`, recess `#0A1120`, card `#162033`, slate-800 `#1E293B`, blue `#2563EB`, blue-light `#60A5FA`, teal `#14B8A6`, teal-dark `#0F766E`, amber `#F59E0B`, red `#EF4444`. Text tiers `#F8FAFC` `#CBD5E1` `#94A3B8` `#64748B`.
- Banned as text: blue `#2563EB` on navy, teal `#14B8A6` on white.
- Borders 1px white 8–12% alpha. Never 1.5px.
- Radius 12–16 for cards and buttons, pill for chips. Buttons 52 tall, label 16 / 600 / −1% tracking. Chips 28 tall, 13 / 500.
- Targets ≥48. Body ≥16, captions 24–28 in Atkinson Hyperlegible Next.
- Icons: 24 grid, 2px round stroke, no emoji, no icon library. Teal dot only on the Raba and Sorot icons, status dots and markers.
- The teal marker always has a white ring (plus a navy outer edge on board photos).
- All UI copy is Bahasa Indonesia, as in the mocks.

## Review Focus

- **Light mode:** a screen switched to the Light variable mode must stay legible. Teal text becomes teal-dark, and no white-on-teal appears. Verified in Task 9.
- **Long Indonesian strings:** the longest copy ("Bahasa Indonesia offline belum terpasang…", "Foto ulang bagian ini") must not overflow at 360 wide. Use auto layout with text wrapping. Checked by screenshot in each screen task.
- **Large font scale:** one Raba and one Sorot frame are duplicated at 200% text size, to show the layout still holds. Done in Task 8.
- **Board photo contrast:** the teal highlight must be visible on both a whiteboard and a blackboard photo. The Sorot screen has one blackboard state (Task 7).
- **Colour-only cues:** every status uses an icon or shape as well as colour. Checked when reviewing screenshots of Tasks 6–8.

---

### Task 1: File, session and pages

- [x] **Step 1:** Load `/figma-use`. Call `create_new_file` (name and plan from Global Constraints, `editorType: "design"`), then `create_session` with the returned key.
- [x] **Step 2:** In `use_figma`, rename page 1 to "Design system" and add a page "Screens".
- [x] **Step 3: Verify:** `get_metadata` lists exactly those two pages. Share the file URL with Praffi.

### Task 2: Variables and text styles

**Produces:** a colour collection "RabaRuang" with modes Dark and Light. Names: `bg`, `recess`, `surface`, `surface-2`, `line`, `line-strong`, `text-1` to `text-4`, `primary`, `primary-text`, `point`, `point-text`, `warn`, `warn-text`, `danger`, `danger-text`, `on-primary`. A number collection `radius/12`, `radius/16`, `radius/pill`, `space/4…32`. Text styles `display/28`, `title/20`, `body/16`, `label/16`, `chip/13`, `kicker/12`, `caption/24` (Atkinson), `readout/26` (Atkinson).

- [x] **Step 1:** Create the variables with Dark values from Global Constraints. Light values: `bg #F8FAFC`, `surface #FFFFFF`, `text-1 #0F172A`, `point-text #0F766E`, `primary-text #2563EB` (on white 5.2:1).
- [x] **Step 2:** Create the text styles. Weights: headings 700, labels 600, body 500.
- [x] **Step 3: Verify:** `get_variable_defs` returns every name above in both modes, and a swatch board on "Design system" renders in a screenshot.

### Task 3: Logo and icon components

**Produces:** components `Logo/Light`, `Logo/Dark` (tile `#1E293B`), `Wordmark`, and `Icon/<name>` for back, close, settings, camera, mic, stop, tone, vibrate, summary, prev, next, warn, retake, text, ready, speak, arrow, raba, sorot.

- [x] **Step 1:** Build each from the `<symbol>` paths in `mock/rough-mock-v2.html`, using its `logo` path data. Stroke colour is bound to `text-1`.
- [x] **Step 2: Verify:** a screenshot of the icon grid matches the mock icon row. Every icon is 24×24 with a 2px stroke.

### Task 4: Core components

**Consumes:** Task 2 variables and styles, Task 3 icons.
**Produces:**
- `Button` with variants `type=primary|secondary|warn|danger|white`, `icon=none|leading`, `size=full|square`
- `IconButton` (44 visual, 48 hit)
- `Chip` with `tone=teal|amber|neutral` and `dot=pulse|still|icon`
- `TopBar` (back, title, subtitle, chip slot)
- `ReadoutCard` with `tone=default|warn`
- `StatusCard` (camera)
- `SorotRow` (home)
- `StatusBar`

- [x] **Step 1:** Build each with auto layout and variable bindings, using the specs in the design doc's Design system section. The pulse is drawn as a faint outer ring, since Figma is static. Note "pulse every 2 s, static with reduced motion" in each component's description.
- [x] **Step 2: Verify:** a screenshot of the component sheet. Buttons are 52 tall, chips 28 tall, and borders 1px.

### Task 5: Board graphics components

**Produces:**
- `RabaCanvas` with variants `state=exploring|uncertain|talkback|empty|changed`, built from the curve, axes, labels A/B/C, finger point and TalkBack focus rectangle (`#22C55E`, drawn by the system)
- `BoardPhoto` with `surface=whiteboard|blackboard` and `highlight=none|B|vague`
- `CaptionPanel` with `state=live|scrolled|error`
- `HomeRabaCard`

- [x] **Step 1:** Build them from the mock geometry: curve `M50 185 C100 180 130 60 170 60 S240 170 300 175` in a 320×240 box, peak B at (170,60).
- [x] **Step 2: Verify:** the screenshot matches mock screens 2–5 and home A.

### Task 6: P1 screens (video)

**Consumes:** Tasks 3–5.

- [x] **Step 1:** On "Screens", build six 360×800 frames in a row: `P1/01 Kamera live`, `P1/02 Raba menjelajah`, `P1/03 Raba label tidak yakin`, `P1/04 Raba TalkBack B`, `P1/05 Sorot sorotan`, `P1/06 Beranda`. Copy comes from the mocks.
- [x] **Step 2: Verify:** `get_screenshot` of each frame side by side with the mock. No overflow, and every element is an instance.

### Task 7: P2 states

- [x] **Step 1:** Build these frames:
  - Camera: `aim "Terlalu jauh"`, `aim "Gambar buram"`, `gagal baca`, `papan tidak dipantau`
  - Raba: `papan berubah` (banner "Papan berubah · ketuk dua kali untuk memuat"), `tidak ada grafik`
  - Sorot: `tanpa sorotan ("bagian ini")`, `kembali ke live`, `mic error`, `paket bahasa belum ada`, `papan hitam`
  - Home: `persiapan belum lengkap`
  - `Siapkan offline` with rows in the four states
  - `Izin kamera & mic`
- [x] **Step 2: Verify:** screenshot each one, checking for icon + colour status cues and no overflow.

### Task 8: P3 screens and large text

- [x] **Step 1:** Build `Tutorial Raba` (3 frames), `Pengaturan` (theme, caption size slider 20–48, sound/vibration toggles, change mode), and `Menu developer` (Hasil, timings, numbers).
- [x] **Step 2:** Duplicate `P1/02` and `P1/05` at 200% text scale.
- [x] **Step 3: Verify:** screenshots, with nothing clipped at 200%.

### Task 9: Light mode pass

- [x] **Step 1:** Duplicate `P1/02`, `P1/05` and `P1/06`, and set the Light variable mode on the duplicates. The camera screen stays dark.
- [x] **Step 2: Verify:** screenshots, checking teal text uses `#0F766E`, blue text uses `#2563EB` on white, and borders are visible.
- [x] **Step 3:** Post the file URL and a summary of the frames to Praffi.
