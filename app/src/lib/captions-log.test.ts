import { expect, test } from "bun:test";
import { captionLog, EMPTY_LOG } from "./captions-log";

const final = (text: string) => ({ type: "final" as const, line: { text } });

test("while the student reads back, new lines are counted, not scrolled to", () => {
  let log = captionLog(EMPTY_LOG, final("satu"));
  log = captionLog(log, { type: "scroll-up" });
  log = captionLog(captionLog(captionLog(log, final("dua")), final("tiga")), final("empat"));
  expect(log.pinned).toBe(false);
  expect(log.unseen).toBe(3);
  log = captionLog(log, { type: "back-to-live" });
  expect(log).toMatchObject({ pinned: true, unseen: 0 });
  expect(log.lines.map((l) => l.text)).toEqual(["satu", "dua", "tiga", "empat"]);
});

test("following live, nothing is unseen and an interim line clears on its final", () => {
  let log = captionLog(EMPTY_LOG, { type: "interim", text: "lalu na" });
  expect(log.interim).toBe("lalu na");
  log = captionLog(log, final("lalu naik"));
  expect(log).toMatchObject({ interim: "", unseen: 0, pinned: true });
});

test("only the last 50 lines are kept", () => {
  let log = EMPTY_LOG;
  for (let i = 0; i < 60; i++) log = captionLog(log, final(`baris ${i}`));
  expect(log.lines.length).toBe(50);
  expect(log.lines[0]!.text).toBe("baris 10");
});
