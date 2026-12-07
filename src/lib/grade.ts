import { areaName } from "./areas";
import type { Attempt, Exam, Letter, Question } from "./types";

export interface QuestionResult {
  q: Question;
  index: number; // position in attempt order
  chosen: Letter | null;
  correct: boolean;
  flagged: boolean;
  /** every answer picked, in order, when the attempt recorded them */
  trail: Letter[] | null;
}

/** How a question's answer changed: by its first and final answers. */
export type ChangeKind = "wrongToRight" | "rightToWrong" | "wrongToWrong" | "changedBack";

export interface ChangeSummary {
  /** false for older attempts that didn't record answer changes */
  tracked: boolean;
  /** whether the review screen was reached (changes are only counted after that) */
  reviewed: boolean;
  /** questions whose answer was changed at least once */
  questions: number;
  /** total number of times an answer was changed */
  switches: number;
  wrongToRight: number;
  rightToWrong: number;
  wrongToWrong: number;
  changedBack: number;
  /** points gained (or lost, if negative) by changing answers */
  net: number;
}

/** Classifies a question's answer changes, or null if it wasn't changed. */
export function changeKind(r: Pick<QuestionResult, "q" | "trail">): ChangeKind | null {
  const t = r.trail;
  if (!t || t.length < 2) return null;
  const first = t[0];
  const last = t[t.length - 1];
  if (first === last) return "changedBack";
  if (last === r.q.answer) return "wrongToRight";
  if (first === r.q.answer) return "rightToWrong";
  return "wrongToWrong";
}

export function summarizeChanges(perQuestion: QuestionResult[], tracked: boolean, reviewed: boolean): ChangeSummary {
  const s: ChangeSummary = {
    tracked,
    reviewed,
    questions: 0,
    switches: 0,
    wrongToRight: 0,
    rightToWrong: 0,
    wrongToWrong: 0,
    changedBack: 0,
    net: 0,
  };
  for (const r of perQuestion) {
    const k = changeKind(r);
    if (!k) continue;
    s.questions += 1;
    s.switches += r.trail!.length - 1;
    s[k] += 1;
  }
  s.net = s.wrongToRight - s.rightToWrong;
  return s;
}

export interface AreaResult {
  area: string;
  label: string;
  correct: number;
  total: number;
}

export interface GradeResult {
  correct: number;
  total: number;
  answered: number;
  percent: number;
  perQuestion: QuestionResult[];
  byArea: AreaResult[]; // weakest first
  changes: ChangeSummary;
}

/** Colour band for a score: red below 80%, yellow 80–99%, green only for a perfect score. */
export function scoreTier(correct: number, total: number): "success" | "warning" | "danger" {
  if (total > 0 && correct >= total) return "success";
  return total > 0 && correct / total >= 0.8 ? "warning" : "danger";
}

export function grade(exam: Exam, attempt: Pick<Attempt, "order" | "answers" | "flags" | "trail" | "reviewed">): GradeResult {
  const byN = new Map(exam.questions.map((q) => [q.n, q]));
  const flags = new Set(attempt.flags);
  const perQuestion: QuestionResult[] = [];
  attempt.order.forEach((n, index) => {
    const q = byN.get(n);
    if (!q) return;
    const chosen = attempt.answers[n] ?? null;
    const trail = attempt.trail ? (attempt.trail[n] ?? (chosen ? [chosen] : [])) : null;
    perQuestion.push({ q, index, chosen, correct: chosen === q.answer, flagged: flags.has(n), trail });
  });

  const areas = new Map<string, AreaResult>();
  for (const r of perQuestion) {
    const key = r.q.pi?.area || "";
    const a = areas.get(key) ?? { area: key, label: areaName(key), correct: 0, total: 0 };
    a.total += 1;
    if (r.correct) a.correct += 1;
    areas.set(key, a);
  }
  const byArea = [...areas.values()].sort(
    (a, b) => a.correct / a.total - b.correct / b.total || b.total - a.total,
  );

  const correct = perQuestion.filter((r) => r.correct).length;
  const total = perQuestion.length;
  return {
    correct,
    total,
    answered: perQuestion.filter((r) => r.chosen).length,
    percent: total ? Math.round((correct / total) * 1000) / 10 : 0,
    perQuestion,
    byArea,
    changes: summarizeChanges(perQuestion, !!attempt.trail, !!attempt.reviewed),
  };
}
