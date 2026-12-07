import type { Attempt, Letter } from "./types";

/** State changes while taking a test. */
export type Action =
  | { type: "answer"; n: number; letter: Letter }
  | { type: "flag"; n: number }
  | { type: "go"; index: number }
  | { type: "tick" }
  | { type: "reviewed" };

export function reducer(a: Attempt, action: Action): Attempt {
  switch (action.type) {
    case "answer": {
      if (a.mode === "practice" && a.answers[action.n]) return a; // locked once revealed
      const cur = a.answers[action.n];
      if (cur === action.letter) return a;
      const answers = { ...a.answers, [action.n]: action.letter };
      // a change only counts once the review screen has been reached, and only for a question that already
      // had an answer then (answering a blank one isn't a change); the trail starts from that answer
      if (!a.reviewed || !a.trail || (!cur && !a.trail[action.n])) return { ...a, answers };
      const picked = a.trail[action.n] ?? [cur!];
      return { ...a, answers, trail: { ...a.trail, [action.n]: [...picked, action.letter] } };
    }
    case "flag":
      return {
        ...a,
        flags: a.flags.includes(action.n) ? a.flags.filter((f) => f !== action.n) : [...a.flags, action.n],
      };
    case "go":
      return { ...a, current: Math.min(a.order.length - 1, Math.max(0, action.index)) };
    case "reviewed":
      return a.reviewed ? a : { ...a, reviewed: true };
    case "tick":
      return { ...a, elapsedSec: a.elapsedSec + 1 };
  }
}
