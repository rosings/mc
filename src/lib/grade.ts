import { areaName } from "./areas";
import type { Attempt, Exam, Letter, Question } from "./types";

export interface QuestionResult {
  q: Question;
  index: number; // position in attempt order
  chosen: Letter | null;
  correct: boolean;
  flagged: boolean;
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
}

/** Colour band for a score: red below 80%, yellow 80–99%, green only for a perfect score. */
export function scoreTier(correct: number, total: number): "success" | "warning" | "danger" {
  if (total > 0 && correct >= total) return "success";
  return total > 0 && correct / total >= 0.8 ? "warning" : "danger";
}

export function grade(exam: Exam, attempt: Pick<Attempt, "order" | "answers" | "flags">): GradeResult {
  const byN = new Map(exam.questions.map((q) => [q.n, q]));
  const flags = new Set(attempt.flags);
  const perQuestion: QuestionResult[] = [];
  attempt.order.forEach((n, index) => {
    const q = byN.get(n);
    if (!q) return;
    const chosen = attempt.answers[n] ?? null;
    perQuestion.push({ q, index, chosen, correct: chosen === q.answer, flagged: flags.has(n) });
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
  };
}
