import { expect, test } from "bun:test";
import { DEFAULT_PREFS, parsePrefs } from "./prefs";

test("a missing or broken file gives the defaults", () => {
  expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
  expect(parsePrefs("{bad")).toEqual(DEFAULT_PREFS);
  expect(parsePrefs("[1,2]")).toEqual(DEFAULT_PREFS);
});

test("saved values are kept, wrong ones fall back, caption size is clamped", () => {
  const prefs = parsePrefs(JSON.stringify({ mode: "sorot", theme: "light", captionSize: 99, tone: false, vibrate: "yes", unknown: 1 }));
  expect(prefs).toEqual({ ...DEFAULT_PREFS, mode: "sorot", theme: "light", captionSize: 48, tone: false });
  expect(parsePrefs(JSON.stringify({ captionSize: 5, mode: "both" }))).toEqual({ ...DEFAULT_PREFS, captionSize: 20 });
});

test("'ask' is kept apart from 'not chosen yet'", () => {
  expect(parsePrefs(JSON.stringify({ mode: "ask" })).mode).toBe("ask");
  expect(parsePrefs(JSON.stringify({ mode: null })).mode).toBeNull();
});

test("the offline defaults are complete and stay offline", () => {
  expect(parsePrefs(null)).toEqual({
    mode: null,
    theme: "system",
    captionSize: 28,
    tone: true,
    vibrate: true,
    autoSummary: true,
    tutorialSeen: false,
  });
});
