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

  it("summarizes answer changes by first and final answer", () => {
    const r = grade(exam, {
      order: [1, 2, 3, 4],
      answers: { 1: "A", 2: "C", 3: "D", 4: "D" },
      // 1: wrong→right, 2: right→wrong, 3: wrong→wrong, 4: changed back (D→A→D)
      trail: { 1: ["B", "A"], 2: ["B", "C"], 3: ["A", "B", "D"], 4: ["D", "A", "D"] },
      reviewed: true,
      flags: [],
    });
    expect(r.changes).toMatchObject({
      tracked: true,
      reviewed: true,
      questions: 4,
      switches: 6,
      wrongToRight: 1,
      rightToWrong: 1,
      wrongToWrong: 1,
      changedBack: 1,
      net: 0,
    });
  });

  it("treats answers without a trail as unchanged, and older attempts as untracked", () => {
    const withTrail = grade(exam, { order: [1, 2], answers: { 1: "A", 2: "B" }, trail: {}, flags: [] });
    expect(withTrail.changes).toMatchObject({ tracked: true, questions: 0, net: 0 });
    expect(withTrail.perQuestion[0].trail).toEqual(["A"]);
    const old = grade(exam, { order: [1], answers: { 1: "A" }, flags: [] });
    expect(old.changes.tracked).toBe(false);
    expect(old.perQuestion[0].trail).toBeNull();
  });
});
