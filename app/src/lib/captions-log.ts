// The caption history for Sorot. While the student scrolls back to reread, the
// view stays still and new lines are only counted; "Kembali ke live" returns.

export type CaptionLine = { text: string; phrase?: string; vague?: boolean };

export type CaptionLog = { lines: CaptionLine[]; interim: string; pinned: boolean; unseen: number };

export type CaptionEvent =
  | { type: "final"; line: CaptionLine }
  | { type: "interim"; text: string }
  | { type: "scroll-up" }
  | { type: "back-to-live" };

const KEEP = 50;

export const EMPTY_LOG: CaptionLog = { lines: [], interim: "", pinned: true, unseen: 0 };

export function captionLog(log: CaptionLog, event: CaptionEvent): CaptionLog {
  switch (event.type) {
    case "final":
      return { ...log, lines: [...log.lines, event.line].slice(-KEEP), interim: "", unseen: log.pinned ? 0 : log.unseen + 1 };
    case "interim":
      return { ...log, interim: event.text };
    case "scroll-up":
      return log.pinned ? { ...log, pinned: false } : log;
    case "back-to-live":
      return { ...log, pinned: true, unseen: 0 };
  }
}
