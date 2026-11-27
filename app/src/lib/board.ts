// A board is what the phone reads from a photo. Coordinates are 0-1000 of the image.
// Ported from the web prototype (legacy/web-prototype/board.js) so both read the same shape.

export type Point = { x: number; y: number };

export type BoardLine = {
  id: string;
  label: string;
  role: "axis" | "curve" | "link";
  points: Point[];
  keywords: string[];
};

export type BoardMark = {
  id: string;
  label: string;
  spoken: string;
  kind: "point" | "shape" | "text" | "formula";
  // For a shape: its name ("jajar genjang") and outline, 0-1000 like the rest.
  shape?: { name: string; outline: Point[] };
  x: number;
  y: number;
  w: number;
  h: number;
  keywords: string[];
  // The text model was not sure of this writing; it is spoken as unreadable.
  uncertain?: boolean;
};

// A word read on the board that belongs to a part (an axis name, the writing
// in a box): where it is, 0-1000 like the rest, so testers can see it was read.
export type BoardLabel = { text: string; x: number; y: number; w: number; h: number };

export type Board = {
  found: boolean;
  hint: string;
  kind: "graph" | "flowchart" | "diagram" | "formula";
  title: string;
  summary: string;
  uncertain: string;
  lines: BoardLine[];
  marks: BoardMark[];
  labels: BoardLabel[];
};

export type BoardElement = BoardLine | BoardMark;

export const isLine = (element: BoardElement): element is BoardLine => "points" in element;

export const spokenOf = (element: BoardElement) => (isLine(element) ? element.label : element.spoken);

// What a board is made of, for telling a new drawing from the same one read
// again. Free text is left out: the text model reads the same words a little
// differently each time (seen on a Galaxy A55: three spellings of one tooltip in
// a minute), so it would make every reading look new. Named points stay in.
export function boardShape(board: Board): string {
  const count = (items: string[]) => [...items].sort().join(",");
  return [
    board.kind,
    count(board.lines.map((l) => l.role)),
    count(board.marks.flatMap((m) => (m.shape ? [m.shape.name] : []))),
    count(board.marks.filter((m) => m.kind === "point").map((m) => m.label)),
  ].join("|");
}

const parabola = Array.from({ length: 25 }, (_, i) => {
  const x = i / 4;
  return { x: Math.round(120 + x * 130), y: Math.round(860 - (6 * x - x * x) * 80) };
});

export const SAMPLE_GRAPH: Board = {
  found: true,
  hint: "",
  kind: "graph",
  title: "Harga terhadap waktu",
  summary: "Contoh. Grafik dengan satu kurva. Harga naik dari titik A ke puncak di titik B, lalu turun ke titik C.",
  uncertain: "",
  lines: [
    { id: "x", label: "Sumbu waktu", role: "axis", points: [{ x: 120, y: 860 }, { x: 950, y: 860 }], keywords: ["waktu", "sumbu x", "mendatar"] },
    { id: "y", label: "Sumbu harga", role: "axis", points: [{ x: 120, y: 860 }, { x: 120, y: 80 }], keywords: ["harga", "sumbu y", "tegak"] },
    { id: "curve", label: "Kurva harga", role: "curve", points: parabola, keywords: ["kurva", "parabola", "garis lengkung"] },
  ],
  marks: [
    { id: "a", label: "A", spoken: "Titik A, harga 5", kind: "point", x: 250, y: 460, w: 60, h: 60, keywords: ["titik a"] },
    { id: "b", label: "B", spoken: "Titik B, harga 9, ini puncaknya", kind: "point", x: 510, y: 140, w: 60, h: 60, keywords: ["titik b", "puncak", "maksimum", "tertinggi"] },
    { id: "c", label: "C", spoken: "Titik C, harga 5", kind: "point", x: 770, y: 460, w: 60, h: 60, keywords: ["titik c"] },
  ],
  labels: [],
};

const POINTING_WORDS = ["ini", "itu", "sini", "situ", "tersebut", "tadi"];

// Words lecturers use about any board. Given to the recognizer as hints so it
// expects them ("sumbu" was heard as "subuh" and "sungguh" without them); they
// do not decide what is highlighted.
export const BOARD_WORDS = ["sumbu", "sumbu x", "sumbu y", "kurva", "grafik", "titik", "garis", "kotak", "bentuk", "lingkaran", "elips", "segitiga", "persegi", "persegi panjang", "jajar genjang", "belah ketupat", "trapesium", "layang-layang", "segi lima", "segi enam", "bintang", "panah", "mendatar", "tegak"];

// The offline recognizer hears "sumbu" as "subuh" (seen on a Galaxy A55).
// "subuh" alone is a real word, so it is fixed only where it names an axis.
const MISHEARD: [RegExp, string][] = [[/\bsubuh(?=\s+(?:mendatar|tegak|x|y|horizontal|vertikal)\b)/gi, "sumbu"]];

// Corrects known mishearings of board words, for both the caption and matching.
export const fixCaption = (text: string) =>
  MISHEARD.reduce(
    (t, [wrong, right]) => t.replace(wrong, (heard) => (heard[0] === heard[0]!.toUpperCase() ? right[0]!.toUpperCase() + right.slice(1) : right)),
    text,
  );

const normalize = (text: string) =>
  ` ${text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim()} `;

// phrase: the words in the sentence that named the part (or pointed), as heard,
// so the caption can mark exactly those words.
export type Match =
  | { element: BoardElement; how: "named"; phrase: string }
  | { element: null; how: "pointing"; phrase: string }
  | { element: null; how: "none"; phrase?: undefined };

// The words of `name` as they appear in `sentence`, keeping the speaker's case.
// Whole words only: "ini" must not be found inside "lainnya" or "Kini".
// Words of a name may be split by punctuation as well as spaces ("titik, B"),
// since matching ignores punctuation too.
const wholeWord = (name: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])${name
      .trim()
      .split(/\s+/)
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("[\\s\\p{P}]+")}(?![\\p{L}\\p{N}])`,
    "iu",
  );
const heard = (sentence: string, name: string) => sentence.match(wholeWord(name))?.[0] ?? name;

// Where `phrase` stands in `text` as a whole word, or -1. The caption marks it there.
export const findPhrase = (text: string, phrase: string) => text.search(wholeWord(phrase));

// Picks the part of the board a sentence is about. "pointing" means the lecturer
// said something like "ini" with no name, so the words alone cannot say where.
export function matchSentence(board: Board, sentence: string): Match {
  const text = normalize(sentence);
  let best: { element: BoardElement; name: string } | null = null;
  let bestScore = 0;
  for (const element of [...board.marks, ...board.lines]) {
    const names = [...element.keywords, element.label].filter((name) => name.trim().length > 1 && text.includes(normalize(name)));
    const score = names.reduce((sum, name) => sum + name.length, 0);
    if (score > bestScore) {
      const longest = names.reduce((a, b) => (b.length > a.length ? b : a));
      best = { element, name: longest };
      bestScore = score;
    }
  }
  if (best) return { element: best.element, how: "named", phrase: heard(sentence, best.name) };
  const pointing = POINTING_WORDS.find((word) => text.includes(` ${word} `));
  return pointing ? { element: null, how: "pointing", phrase: heard(sentence, pointing) } : { element: null, how: "none" };
}

export type ProjectedLine = { source: BoardLine; points: Point[] };
export type ProjectedMark = { source: BoardMark; x: number; y: number; w: number; h: number; outline?: Point[] };
export type View = { lines: ProjectedLine[]; marks: ProjectedMark[]; labels: BoardLabel[] };

// Scales a board onto a screen area of the same aspect ratio as the photo.
export function project(board: Board, width: number, height: number): View {
  const sx = (x: number) => (x / 1000) * width;
  const sy = (y: number) => (y / 1000) * height;
  return {
    lines: board.lines.map((line) => ({ source: line, points: line.points.map((p) => ({ x: sx(p.x), y: sy(p.y) })) })),
    marks: board.marks.map((mark) => ({
      source: mark,
      x: sx(mark.x),
      y: sy(mark.y),
      w: sx(mark.w),
      h: sy(mark.h),
      outline: mark.shape?.outline.map((p) => ({ x: sx(p.x), y: sy(p.y) })),
    })),
    labels: board.labels.map((label) => ({ ...label, x: sx(label.x), y: sy(label.y), w: sx(label.w), h: sy(label.h) })),
  };
}

function distanceToSegment(px: number, py: number, a: Point, b: Point) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / length)) : 0;
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

const ROLE_ORDER = { curve: 0, link: 1, axis: 2 } as const;

// Marks win over lines, and curves win over axes, so a finger on a crossing hears the content.
export function hitTest(view: View, x: number, y: number, tolerance: number): BoardElement | null {
  for (const mark of view.marks) {
    const inside =
      Math.abs(x - mark.x) <= Math.max(mark.w / 2, tolerance) && Math.abs(y - mark.y) <= Math.max(mark.h / 2, tolerance);
    if (inside) return mark.source;
  }
  const lines = [...view.lines].sort((a, b) => ROLE_ORDER[a.source.role] - ROLE_ORDER[b.source.role]);
  for (const line of lines) {
    for (let i = 1; i < line.points.length; i++) {
      if (distanceToSegment(x, y, line.points[i - 1]!, line.points[i]!) <= tolerance) return line.source;
    }
  }
  return null;
}

// A board part for the native Raba canvas (modules/raba-touch), in the view's
// dp. Lines carry their points flattened (x0, y0, x1, y1, …).
export type CanvasNode = {
  id: string;
  label: string;
  kind: "line" | "mark";
  role?: BoardLine["role"];
  points?: number[];
  x?: number;
  y?: number;
  w?: number;
  h?: number;
};
const ROLE_ORDER_TALKBACK = { axis: 0, curve: 1, link: 2 } as const;

// What TalkBack can reach on the canvas, in swipe order: axes, then curves,
// then labelled parts left to right. Labels come last on purpose: TalkBack
// reaches them last, after the lines that frame them.
export function rabaNodes(view: View): CanvasNode[] {
  const lines = [...view.lines]
    .sort((a, b) => ROLE_ORDER_TALKBACK[a.source.role] - ROLE_ORDER_TALKBACK[b.source.role])
    .map((l): CanvasNode => ({ id: l.source.id, label: l.source.label, kind: "line", role: l.source.role, points: l.points.flatMap((p) => [p.x, p.y]) }));
  const marks = [...view.marks]
    .sort((a, b) => a.x - b.x)
    .map((m): CanvasNode => ({ id: m.source.id, label: m.source.spoken, kind: "mark", x: m.x, y: m.y, w: m.w, h: m.h }));
  return [...lines, ...marks];
}

// Whether a freshly read board should be offered to the student: it must be a
// real drawing, differ from the one being explored, and not be one they
// already put off with "Nanti" (or the camera would offer it every re-read).
export const isNewBoard = (shape: string, known: string, dismissed: ReadonlySet<string>) => shape !== "" && shape !== known && !dismissed.has(shape);
