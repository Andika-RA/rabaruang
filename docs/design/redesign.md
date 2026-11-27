# RabaRuang redesign — design

**Date:** 2026-11-27 · **Status:** approved 2026-11-27, built in [Figma](https://www.figma.com/design/8OzhziFSb8QS3GVkzKyNOU) · **Evidence:** [research/accessible-design.md](../research/accessible-design.md) · **Mocks:** [mock/](mock/)

## Intent

Turn the tester-style prototype UI into the final RabaRuang app. The new design is what the semifinal video (script revision 4, kept outside the repo; deadline 30 Nov 2026) re-enacts, so every screen shown in the video must be designed in Figma, then built in the app before recording. The video may only show what the app really does.

**Product focus:** Raba (blind and low-vision students) is the main mode. Sorot (Deaf and hard-of-hearing students) is an extension powered by the same board reading.

## Goals

- One coherent design system derived from the logo, usable in Figma and in code.
- The video screens designed first: live camera, Raba, Sorot with a highlight.
- Accessible by evidence: TalkBack-first, low-vision contrast, stable captions.

## Non-goals

- Mascot. The teal dot from the logo is the only "character".
- Tester-only UI in the main flow (Hasil tab, sharp/ink/motion numbers, timings). These move to a hidden developer menu.
- Saving results (still undecided in the product definition).

## Anti-goals

- Showing a "dream app" in the video that the real app does not do.
- Content moving under the user's finger or eyes.
- Guessing a highlight when the lecturer's reference is vague.

## Approaches considered

- **A. Choose mode once at start, remembered (chosen).** Raba and Sorot serve different users with opposite outputs (sound vs text). Tabs would be one more TalkBack stop and a mis-tap could switch modes.
- **B. One session with Raba/Sorot tabs (current app).** Simpler to code, rejected for the reason above.
- Mascot: rejected (adds assets and visual noise, feels childish for university students, invisible to blind users).

## Design system

| Token | Value | Use |
|---|---|---|
| navy | `#0F172A` | dark theme background, light theme text |
| blue | `#2563EB` | primary buttons (white text 5.2:1), curve and pitch graphic |
| blue-light | `#60A5FA` | blue text and icons on navy (blue-600 on navy is 3.4:1, banned for text) |
| teal | `#14B8A6` | "the point": finger position in Raba, referenced part in Sorot, active state. On navy 7.2:1 |
| teal-dark | `#0F766E` | teal text and icons in the light theme (teal on white is 2.5:1, banned for text) |
| slate | `#1E293B` `#334155` `#94A3B8` `#E2E8F0` | surfaces, borders, secondary text. Cards on navy need a slate-400 border |
| amber | status only | uncertain ("kurang yakin") |
| red | status only | camera lost, failure |

- **Theme:** follows the system, with an in-app override (System / Dark / Light). Navy is the dark theme and the brand look used in the video. Camera screens are always dark.
- **Teal marker:** always a teal dot with a white ring, plus a navy outer edge on photos, so it reads on white and black boards. Never colour alone: pair with shape and a letter tag.
- **Type:** Plus Jakarta Sans for headings and buttons (weights one step heavier: body 500, labels 600, headings 700). Atkinson Hyperlegible Next for captions, numbers and graph labels. Body 18sp, nothing under 16sp, captions 28sp default. Layouts must survive 200% font scale.
- **Shape:** radius 12–16 for cards and buttons (scaled up from Linear and Cloudflare Kumo, which use 8 on desktop), round-capped strokes.
- **Targets:** 48dp minimum, 52dp buttons, 8dp gaps.
- **Surfaces:** depth comes from lightness, not shadows: canvas `#0A1120` (recessed), background navy, card `#162033`. Borders are 1px white at 8–12% alpha, never 1.5px. With Android high-contrast text on, borders turn solid (Linear's Increase Contrast pattern).
- **Buttons:** label 16px weight 600, tracking −0.01em. Primary: blue fill, 1px top highlight, darker blue ring. Secondary: white 6% fill, 1px white 12% ring. Warn and danger: tinted fill, no thick outline. Pressed: scale 0.97, about 160ms. Disabled: opacity 0.5. Focus: 2px ring, 2px offset.
- **Status chips (chosen style A):** 28dp pill, gradient tint fill, hairline tint ring, 13px weight 500, very light text (`#CCFBF1` on teal). The dot is the logo's point: teal with a thin white ring. It pulses (one ping every 2 s) only while something is running (Dipantau, Mendengar, Membaca…). "Siap" has a still dot. Amber chips use the warning icon, never a dot, and never pulse. Neutral navy chips sit on camera images.
- **Icons:** drawn in-house, no icon library and no emoji. 24 grid, 2px round strokes, monochrome. Only the Raba and Sorot icons carry the teal dot accent. First set: back, close, settings, camera, mic, stop, tone, vibrate, summary, previous, next, warning, retake, text size, ready, spoken, arrow, Raba, Sorot.
- **Logo:** rebuilt as an SVG vector from the measured artwork. In the dark theme the tile's navy becomes `#1E293B`, so it stays visible on a navy background.
- **Contrast:** reading text aims for 7:1, 4.5:1 is the floor.
- **Motion:** pulses at 1 s period or slower, static when the system removes animations, nothing flashes more than 3 times per second.

## Screens

Video screens first, in this order:

1. **Live camera.** Dark full-bleed camera, one status element (`Memantau papan` → `Papan terlihat. Membaca.` → ready). Spoken aiming hints, auto-capture when steady, manual capture fallback. Clear camera status.
2. **Raba, exploring.** Board drawing with the curve in blue, the teal dot under the finger, spoken summary button, element order for TalkBack swipes (summary → axes → curve → labelled points → formula).
3. **Raba, uncertain label.** The unread label is marked with the uncertain style and spoken as "Tulisan tidak terbaca", with one recovery action.
4. **Raba, TalkBack focus on label B.** The Android TalkBack focus rectangle (drawn by the system) shown on label B, to match the video line "With TalkBack on, every label is still reachable".
5. **Sorot with highlight.** Board and captions on one screen, captions never cover the board. About 3 roll-up lines, the line being read stays still. "titik B" is underlined and bold in teal in the caption, and B is ringed in teal on the board.

**Home (chosen style A):** header with logo and settings, the heading "Pilih cara belajar", and a Raba card on the card surface. The card shows a real preview of the Raba canvas (curve, teal point under a finger, label B) and a full-width "Mulai Raba" primary button. Blue is limited to the curve and the button, with no large blue block. Below it, Sorot is a compact secondary row, and "Siap dipakai offline" sits at the foot.

**Full scope in Figma (decided 27 Nov: design everything now, so the whole app is visible).** Nine screens, about 22 states:

| Screen | States | Priority |
|---|---|---|
| Live camera | reading, aiming hints ("Terlalu jauh", "Gambar buram"), read failed, board out of view ("Papan tidak dipantau") | P1 video + P2 |
| Raba | exploring, uncertain label, TalkBack on B, "Papan berubah" (update held until the finger lifts), empty or no graph found | P1 video + P2 |
| Sorot | with highlight, no highlight ("bagian ini"), scrolled back + "Kembali ke live", mic off or error, language pack missing | P1 video + P2 |
| Home | normal, setup incomplete | P2 |
| Siapkan offline | checklist of model, speech pack and voice: not yet / downloading / ready / unsupported | P2 |
| Camera and mic permission | privacy explanation before the Android prompt | P2 |
| Raba tutorial | 30–60 s first-run walkthrough | P3 |
| Settings | theme, caption size, sound and vibration, change mode | P3 |
| Developer menu | Hasil tab, timings, sharp/ink/motion numbers | P3 |

Build order: P1 first, because the video depends on it.

Previously listed as later, now in scope: "Siapkan offline" checklist, Sorot without a highlight, settings with theme and caption size, developer menu.

## Decided outside this doc

- Video script changes the Sorot highlight from yellow `#FDE68A` to teal (to be aligned in the video thread).

## Left to the builder

- Exact spacing scale, icon set, component variants.
- Earcon and vibration patterns (need a real phone, the emulator is unreliable for this app).
- Whether the Raba canvas gets a native `ExploreByTouchHelper` view before 30 Nov, so the tone also plays with TalkBack on. The current app reaches labels with TalkBack but not the tone, and the video claims only that.
