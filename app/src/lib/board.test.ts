/// <reference types="bun" />
import { expect, test } from "bun:test";
import { SAMPLE_GRAPH, boardShape, fixCaption, hitTest, findPhrase, isNewBoard, matchSentence, project, rabaNodes } from "./board";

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

test("the native canvas gets axes, then curves, then labels left to right", () => {
  const nodes = rabaNodes(project(SAMPLE_GRAPH, 360, 360));
  // TalkBack's swipe order; labels last so they sit on top of the curve.
  expect(nodes.map((n) => n.id)).toEqual(["x", "y", "curve", "a", "b", "c"]);
  expect(nodes.find((n) => n.id === "b")).toMatchObject({ kind: "mark", label: "Titik B, harga 9, ini puncaknya" });
  const curve = nodes.find((n) => n.id === "curve")!;
  expect(curve).toMatchObject({ kind: "line", role: "curve", label: "Kurva harga" });
  // Points go across flattened (x0, y0, x1, y1, …) in the view's dp.
  expect(curve.points!.length).toBe(SAMPLE_GRAPH.lines[2]!.points.length * 2);
  expect(curve.points!.slice(0, 2)).toEqual([(120 / 1000) * 360, (860 / 1000) * 360]);
});

test("a board the student put off with Nanti is not offered again; a new drawing is", () => {
  const known = boardShape(SAMPLE_GRAPH);
  const curve = SAMPLE_GRAPH.lines.find((l) => l.role === "curve")!;
  const twoCurves = boardShape({ ...SAMPLE_GRAPH, lines: [...SAMPLE_GRAPH.lines, { ...curve, id: "k2" }] });
  expect(isNewBoard(twoCurves, known, new Set())).toBe(true);
  expect(isNewBoard(twoCurves, known, new Set([twoCurves]))).toBe(false);
  expect(isNewBoard(known, known, new Set())).toBe(false);
  expect(isNewBoard("", known, new Set())).toBe(false);
});

test("the caption marks the phrase as a whole word, not inside another word", () => {
  expect(findPhrase("Kini perhatikan bagian ini", "ini")).toBe(23);
  expect(findPhrase("lalu naik sampai titik B", "titik B")).toBe(17);
  expect(findPhrase("tidak ada", "ini")).toBe(-1);
});

test("a name split by punctuation in the caption is still found and marked", () => {
  const match = matchSentence(SAMPLE_GRAPH, "lalu naik sampai titik, B");
  expect(match.phrase).toBe("titik, B");
  expect(findPhrase("lalu naik sampai titik, B", match.phrase!)).toBe(17);
});
