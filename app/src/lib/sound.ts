// Tone, speech and a short buzz for Raba. Ported from the web prototype's Web
// Audio code: react-native-audio-api implements the same API natively.

import * as Speech from "expo-speech";
import { Vibration } from "react-native";
import { AudioContext, type GainNode, type OscillatorNode, type StereoPannerNode } from "react-native-audio-api";
import type { BoardLine } from "./board";

// Phone speakers barely play below about 300 Hz, so the lowest notes stay
// above that (testers heard no tone near the bottom of a board, nor on an axis
// at 110 Hz).
const PITCH_LOW = 330;
const PITCH_HIGH = 1320;
const AXIS_PITCH = 300;

let resting: ReturnType<typeof setTimeout> | undefined; // a pause waiting for the fade out
let audio: { ctx: AudioContext; osc: OscillatorNode; gain: GainNode; pan: StereoPannerNode } | null = null;

function ensureAudio() {
  if (audio) return audio;
  const ctx = new AudioContext();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const pan = ctx.createStereoPanner();
  gain.gain.value = 0;
  osc.connect(gain);
  gain.connect(pan);
  pan.connect(ctx.destination);
  osc.start();
  audio = { ctx, osc, gain, pan };
  return audio;
}

// height and across are 0-1: how high the finger is, and how far right.
export function playTone(role: BoardLine["role"], height: number, across: number) {
  const { ctx, osc, gain, pan } = ensureAudio();
  // Paused while no finger is down, or by Android; either way it plays again.
  clearTimeout(resting);
  if (ctx.state !== "running") ctx.resume();
  const now = ctx.currentTime;
  osc.type = role === "curve" ? "sine" : role === "link" ? "triangle" : "square";
  const pitch = role === "axis" ? AXIS_PITCH : PITCH_LOW + height * (PITCH_HIGH - PITCH_LOW);
  osc.frequency.setTargetAtTime(pitch, now, 0.01);
  gain.gain.setTargetAtTime(role === "axis" ? 0.12 : 0.3, now, 0.01);
  pan.pan.setTargetAtTime(across * 2 - 1, now, 0.01);
}

export function stopTone() {
  if (audio) audio.gain.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.01);
}

// The finger lifted: pause the audio output, which otherwise keeps the phone
// busy (and warm) for the whole lecture. The next tone resumes it, and cancels
// a pause still waiting for the fade out.
export function restTone() {
  stopTone();
  const ctx = audio?.ctx;
  clearTimeout(resting);
  if (ctx) resting = setTimeout(() => ctx.suspend(), 100);
}

// expo-speech on Android only accepts a bare language code ("id"); "id-ID"
// silently falls back to the phone's default voice, usually English. "id"
// alone picks the phone's Indonesian voice. No voice is named: expo-speech
// looks a named voice up in a list that is null while Android's speech engine
// restarts, and that throws where the app cannot catch it (seen on a Galaxy
// A55: "getVoices(...) must not be null").

// Whether an Indonesian voice is installed. The engine reports no voices, or
// fails, while it is still starting, so ask a few times before answering no.
export async function findIndonesianVoice(): Promise<boolean> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const voices = await Speech.getAvailableVoicesAsync();
      if (voices.length) return voices.some((v) => /^(id|in)([-_]|$)/i.test(v.language));
    } catch {
      // not ready yet
    }
    await new Promise((done) => setTimeout(done, 1000));
  }
  return false;
}

export function speak(text: string) {
  Speech.stop();
  Speech.speak(text, { language: "id" });
}

// The same words twice within 3 s are said once, so a resting finger is quiet.
let last = { text: "", at: 0 };
export function say(text: string) {
  const now = Date.now();
  if (text === last.text && now - last.at < 3000) return;
  last = { text, at: now };
  speak(text);
}

// A short pulse while the finger is on a line, a longer one on a label or
// shape. A system "light impact" was barely felt on testers' phones; a plain
// vibration of a set length is felt the same everywhere.
const PULSE_MS = 25;
const STRONG_MS = 70;
let lastBuzz = 0;
export function buzz(strong = false) {
  const now = Date.now();
  if (!strong && now - lastBuzz < 120) return;
  lastBuzz = now;
  Vibration.vibrate(strong ? STRONG_MS : PULSE_MS);
}
