/// <reference types="bun" />
import { expect, test } from "bun:test";
import { SAMPLE_GRAPH, boardShape, fixCaption, hitTest, matchSentence, project, talkbackSpots } from "./board";

const view = project(SAMPLE_GRAPH, 1000, 1000);

test("a finger on the curve finds the curve, not the axis below it", () => {
  expect(hitTest(view, 380, 220, 24)?.id).toBe("curve");
});

test("a named point wins over the curve running through it", () => {
  expect(hitTest(view, 510, 140, 24)?.id).toBe("b");
});

test("blank board finds nothing", () => {
  expect(hitTest(view, 510, 600, 24)).toBeNull();
});

test("a sentence naming a part anchors to that part", () => {
  expect(matchSentence(SAMPLE_GRAPH, "Lalu naik sampai puncak di titik B.").element?.id).toBe("b");
  expect(matchSentence(SAMPLE_GRAPH, "Sumbu tegak menunjukkan harga barang.").element?.id).toBe("y");
});

test("bare pointing is reported as pointing, never as a confident match", () => {
  expect(matchSentence(SAMPLE_GRAPH, "Perhatikan bagian ini ya.")).toEqual({ element: null, how: "pointing", phrase: "ini" });
});

test("unrelated talk matches nothing", () => {
  expect(matchSentence(SAMPLE_GRAPH, "Tugas dikumpulkan minggu depan.").how).toBe("none");
});

test("an axis misheard as 'subuh' is corrected, but the word subuh alone is kept", () => {
  // Heard on a Galaxy A55: "lalu liat subuh mendatar itu waktu".
  expect(fixCaption("lalu liat subuh mendatar itu waktu")).toBe("lalu liat sumbu mendatar itu waktu");
  expect(fixCaption("Subuh tegak")).toBe("Sumbu tegak");
  expect(fixCaption("kuliah subuh tadi")).toBe("kuliah subuh tadi");
});

test("the same board read with different text keeps its shape; a new curve changes it", () => {
  const text = (label: string) => ({ id: "t", label, spoken: label, kind: "text" as const, x: 0, y: 0, w: 1, h: 1, keywords: [] });
  const misread = { ...SAMPLE_GRAPH, marks: [...SAMPLE_GRAPH.marks, text("Scroll whee or Space")] };
  expect(boardShape(misread)).toBe(boardShape(SAMPLE_GRAPH));
  const curve = SAMPLE_GRAPH.lines.find((l) => l.role === "curve")!;
  const more = { ...SAMPLE_GRAPH, lines: [...SAMPLE_GRAPH.lines, { ...curve, id: "k2" }] };
  expect(boardShape(more)).not.toBe(boardShape(SAMPLE_GRAPH));
});

test("a match says which words named the part, as heard, so the caption can mark them", () => {
  expect(matchSentence(SAMPLE_GRAPH, "lalu naik sampai titik B").phrase).toBe("titik B");
  expect(matchSentence(SAMPLE_GRAPH, "Lihat Sumbu Y di kiri").phrase).toBe("Sumbu Y");
  expect(matchSentence(SAMPLE_GRAPH, "Tugas dikumpulkan minggu depan.").phrase).toBeUndefined();
});

test("an unsure label does not change the board's shape, so re-reads do not loop", () => {
  const unsure = { id: "u", label: "h4rg?", spoken: "Tulisan tidak terbaca", kind: "text" as const, x: 0, y: 0, w: 1, h: 1, keywords: [], uncertain: true };
  expect(boardShape({ ...SAMPLE_GRAPH, marks: [...SAMPLE_GRAPH.marks, unsure] })).toBe(boardShape(SAMPLE_GRAPH));
});

test("a pointing word is found as a whole word only", () => {
  expect(matchSentence(SAMPLE_GRAPH, "yang lainnya nanti, perhatikan ini").phrase).toBe("ini");
});

test("TalkBack reaches axes, then curves, then labels left to right, one stop per line", () => {
  const spots = talkbackSpots(project(SAMPLE_GRAPH, 360, 360));
  expect(spots.map((s) => s.key)).toEqual(["x", "y", "curve", "a", "b", "c"]);
  // Labels come last so they sit on top of the curve that runs through them.
  expect(spots.every((s) => s.w >= 48 && s.h >= 48)).toBe(true);
  expect(spots.find((s) => s.key === "b")?.label).toBe("Titik B, harga 9, ini puncaknya");
  // A two-point axis gets its stop halfway along, not at an end.
  const x = spots.find((s) => s.key === "x")!;
  expect(x.x + x.w / 2).toBeCloseTo(((120 + 950) / 2 / 1000) * 360, 5);
});
