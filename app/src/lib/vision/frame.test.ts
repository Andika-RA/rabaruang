/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { change, checkFrame, inkChanged, inkShare, judge, LIMITS, moved, needsReread, settled, type FrameCheck } from "./frame";
import type { Gray } from "./ink";

const W = 240;
const H = 180;

// A light board with a dark curve; blur > 0 smears it, shift moves it sideways,
// flip draws it the other way up (same ink, other places).
function frame({ blur = 0, shift = 0, blank = false, flip = false } = {}): Gray {
  const data = new Uint8Array(W * H).fill(225);
  if (!blank) {
    for (let x = 20; x < 220; x++) {
      const bump = 110 * Math.sin(((x - 20) / 200) * Math.PI);
      const y = Math.round(flip ? 30 + bump : 150 - bump);
      for (let dy = -1; dy <= 1; dy++) data[(y + dy) * W + x + shift] = 40;
    }
  }
  if (blur) {
    const copy = data.slice();
    for (let y = blur; y < H - blur; y++)
      for (let x = blur; x < W - blur; x++) {
        let s = 0;
        for (let dy = -blur; dy <= blur; dy++) for (let dx = -blur; dx <= blur; dx++) s += copy[(y + dy) * W + x + dx]!;
        data[y * W + x] = s / (2 * blur + 1) ** 2;
      }
  }
  return { data, width: W, height: H };
}

test("a sharp, still board with ink becomes ready after enough steady checks", () => {
  const check = checkFrame(frame(), frame());
  let steady = 0;
  const states = [];
  for (let i = 0; i < LIMITS.steadyFrames; i++) {
    const result = judge(check, steady);
    steady = result.steady;
    states.push(result.state);
  }
  expect(states.at(-1)).toBe("siap");
  expect(states.slice(0, -1).every((s) => s !== "siap")).toBe(true);
});

test("a blank wall is reported as nothing to read", () => {
  expect(judge(checkFrame(frame({ blank: true }), null), 0).state).toBe("kosong");
});

test("a blurred frame is not read", () => {
  expect(judge(checkFrame(frame({ blur: 4 }), frame({ blur: 4 })), 5)).toEqual({ state: "buram", steady: 0 });
});

test("a moving phone resets the steady count", () => {
  expect(judge(checkFrame(frame({ shift: 8 }), frame()), 5)).toEqual({ state: "goyang", steady: 0 });
});

test("the first frame is never ready, because stillness is unknown", () => {
  const first: FrameCheck = checkFrame(frame(), null);
  expect(judge(first, 0).state).not.toBe("siap");
});

test("a 1 px hand tremor still counts as steady", () => {
  expect(judge(checkFrame(frame({ shift: 1 }), frame()), 0)).toEqual({ state: "goyang", steady: 1 });
  expect(judge(checkFrame(frame({ shift: 1 }), frame()), 1).state).toBe("siap");
});

describe("watching for changes", () => {
  test("new drawing (more ink) is a change", () => {
    expect(inkChanged(0.052, 0.04, 0)).toBe(true);
  });
  test("erasing (less ink) is a change", () => {
    expect(inkChanged(0.03, 0.04, 0)).toBe(true);
  });
  test("a drifting hand with the same drawing is not", () => {
    expect(inkChanged(0.046, 0.04, 0)).toBe(false);
  });
  test("one flickering frame does not count as a change", () => {
    // Galaxy A55, still phone: ink shares of consecutive frames.
    const recent = [0.009, 0.008, 0.015, 0.009, 0.008];
    expect(inkChanged(settled(recent), 0.009, 0)).toBe(false);
    expect(inkChanged(settled([...recent, 0.018, 0.017, 0.018]), 0.009, 0)).toBe(true);
  });
  test("a drawing erased and redrawn elsewhere, with the same ink, is a change", () => {
    const before = checkFrame(frame(), null);
    const after = checkFrame(frame({ flip: true }), null);
    expect(Math.abs(after.ink - before.ink)).toBeLessThan(before.ink * LIMITS.inkGrowth);
    expect(inkChanged(after.ink, before.ink, moved(after.places, before.places))).toBe(true);
  });
  test("a change is read, but never right after a reading", () => {
    expect(needsReread(true, 5000)).toBe(true);
    expect(needsReread(true, 1000)).toBe(false);
    expect(needsReread(false, 5000)).toBe(false);
  });
  test("reads again after a while in case a change was missed", () => {
    expect(needsReread(false, LIMITS.rereadMaxMs)).toBe(true);
  });
  test("a hand drifting a few pixels does not move the ink's places", () => {
    expect(moved(checkFrame(frame({ shift: 6 }), null).places, checkFrame(frame(), null).places)).toBeLessThan(LIMITS.inkMoved / 3);
  });
});

test("flickering moire does not move the ink or motion measures", () => {
  // Same drawing, two frames whose faint moire stripes sit in different places.
  const moire = (offset: number) => {
    const g = frame();
    for (let y = 10 + offset; y < H - 10; y += 6) for (let x = 0; x < W; x++) if (g.data[y * W + x]! > 200) g.data[y * W + x] = 205;
    return g;
  };
  const a = moire(0);
  const b = moire(3);
  expect(Math.abs(inkShare(a) - inkShare(b))).toBeLessThan(inkShare(a) * 0.05);
  expect(change(a, b)).toBeLessThan(LIMITS.change / 3);
  expect(moved(checkFrame(a, null).places, checkFrame(b, null).places)).toBeLessThan(LIMITS.inkMoved / 3);
});
