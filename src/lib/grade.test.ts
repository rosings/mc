import { describe, expect, it } from "vitest";
import { grade } from "./grade";
import type { Exam, Letter, Question } from "./types";

const q = (n: number, answer: Letter, area: string): Question => ({
  n,
  stem: `Q${n}`,
  choices: { A: "a", B: "b", C: "c", D: "d" },
  answer,
  rationale: "r",
  pi: { code: `${area}:001`, area, text: "" },
  sources: [],
});

const exam: Exam = {
  id: "x",
  cluster: "C",
  level: "Regionals",
  stage: "Regionals",
  year: 2025,
  variant: 1,
  title: "t",
  sourcePdf: "x.pdf",
  questions: [q(1, "A", "FI"), q(2, "B", "FI"), q(3, "C", "OP"), q(4, "D", "OP")],
};

describe("grade", () => {
  it("scores answers, treats blanks as wrong, and keeps flags", () => {
    const r = grade(exam, { order: [1, 2, 3, 4], answers: { 1: "A", 2: "C", 3: "C" }, flags: [2] });
    expect(r.correct).toBe(2);
    expect(r.total).toBe(4);
    expect(r.answered).toBe(3);
    expect(r.percent).toBe(50);
    expect(r.perQuestion[1]).toMatchObject({ chosen: "C", correct: false, flagged: true });
    expect(r.perQuestion[3]).toMatchObject({ chosen: null, correct: false });
  });

  it("breaks down by area, weakest first", () => {
    const r = grade(exam, { order: [1, 2, 3, 4], answers: { 1: "A", 2: "B", 3: "A" }, flags: [] });
    expect(r.byArea.map((a) => [a.area, a.correct, a.total])).toEqual([
      ["OP", 0, 2],
      ["FI", 2, 2],
    ]);
    expect(r.byArea[1].label).toBe("Financial Analysis");
  });

  it("grades only the questions in the order (subset retake)", () => {
    const r = grade(exam, { order: [4, 2], answers: { 4: "D" }, flags: [] });
    expect(r.total).toBe(2);
    expect(r.correct).toBe(1);
    expect(r.perQuestion.map((p) => p.q.n)).toEqual([4, 2]);
  });
});
