import { describe, expect, it } from "vitest";
import { detectMeta, examTitle } from "./meta";
import { assemble, findKeyStart, splitInlineChoices, type Line } from "./parse";

const lines = (texts: string[]): Line[] => texts.map((t, i) => ({ t, p: 0, y0: i * 12, y1: i * 12 + 10, ph: 792 }));

describe("parser", () => {
  const doc = lines([
    "1. Which color is the sky",
    "on a clear day?",
    "A. Blue   C. Red",
    "B. Green",
    "D. Black",
    "2. Two plus two is",
    "A. three",
    "B. four",
    "C. five",
    "D. six",
    "1. A",
    "Blue. The sky looks blue because air scatters",
    "blue light most.",
    "SOURCE: SC:001 Explain the sky",
    "SOURCE: Some textbook",
    "2. B",
    "Four. Basic arithmetic.",
    "SOURCE: MA:002",
  ]);

  it("splits questions from the key and joins them", () => {
    const ks = findKeyStart(doc);
    expect(ks).toBe(10);
    const { questions, errors } = assemble(doc.slice(0, ks), doc.slice(ks));
    expect(errors).toEqual([]);
    expect(questions).toHaveLength(2);
    expect(questions[0]).toMatchObject({
      n: 1,
      stem: "Which color is the sky on a clear day?",
      choices: { A: "Blue", B: "Green", C: "Red", D: "Black" },
      answer: "A",
      rationale: "Blue. The sky looks blue because air scatters blue light most.",
      pi: { code: "SC:001", area: "SC", text: "Explain the sky" },
      sources: ["Some textbook"],
    });
    expect(questions[1]).toMatchObject({ answer: "B", pi: { code: "MA:002" } });
  });

  it("reports questions with missing choices", () => {
    const broken = lines(["1. Pick one", "A. x", "B. y", "C. z", "1. A", "Because."]);
    const { errors } = assemble(broken.slice(0, 4), broken.slice(4));
    expect(errors).toContain("Q1: choices ABC");
  });

  it("splits two-column choices only when every piece is a choice", () => {
    expect(splitInlineChoices("A. foo  C. bar")).toEqual(["A. foo", "C. bar"]);
    expect(splitInlineChoices("A. Plan B. Execute")).toEqual(["A. Plan", "B. Execute"]);
    expect(splitInlineChoices("not a choice C. bar")).toEqual(["not a choice C. bar"]);
  });

  it("splits a choice that starts mid-line after the stem", () => {
    const q = lines(["1. The sky is A. blue", "B. green", "C. red", "D. black", "1. A", "Blue. Scattering.", "SOURCE: SC:001"]);
    const { questions, errors } = assemble(q.slice(0, 4), q.slice(4));
    expect(errors).toEqual([]);
    expect(questions[0]).toMatchObject({ stem: "The sky is", choices: { A: "blue", B: "green" } });
  });

  it("does not split a stem that merely contains 'A.'", () => {
    const q = lines(["1. Which is better than Business A. Which one?", "A. x", "B. y", "C. z", "D. w", "1. A", "X.", "SOURCE: SC:001"]);
    const { questions } = assemble(q.slice(0, 5), q.slice(5));
    expect(questions[0].stem).toBe("Which is better than Business A. Which one?");
  });

  it("reads key entries whose letter is on the next line or missing", () => {
    const q = lines([
      "1. One", "A. apple", "B. pear", "C. plum", "D. fig",
      "2. Two", "A. red", "B. blue", "C. green", "D. pink",
      "1.", "B", "Pear. Because.", "SOURCE: SC:001",
      "2.", "Green. Leaves are green.", "SOURCE: SC:002",
    ]);
    const { questions } = assemble(q.slice(0, 10), q.slice(10));
    expect(questions.map((x) => x.answer)).toEqual(["B", "C"]);
  });
});

describe("detectMeta", () => {
  it("reads cluster, year, and level from the cover and test number", () => {
    const m = detectMeta("exam.pdf", "Finance Cluster Exam INSTRUCTIONS ... Test 1305 ... Copyright © 2025 by MBA Research");
    expect(m).toMatchObject({ cluster: "Finance", year: 2025, level: "Regionals", testNumber: "1305" });
  });

  it("prefers the file name for the level", () => {
    const m = detectMeta("Marketing_ICDC_2019.pdf", "Marketing Cluster Exam Copyright © 2019");
    expect(m).toMatchObject({ cluster: "Marketing", level: "ICDC", year: 2019 });
  });

  it("recognises older HS ICDC headers", () => {
    const m = detectMeta("x.pdf", "2013 HS ICDC BUSINESS MANAGEMENT AND ADMINISTRATION CLUSTER EXAM 1");
    expect(m).toMatchObject({ cluster: "Business Management and Administration", year: 2013, level: "ICDC" });
  });

  it("leaves unknown fields empty", () => {
    expect(detectMeta("scan.pdf", "")).toMatchObject({ cluster: null, level: null, year: null });
  });
});

describe("examTitle", () => {
  it("formats titles like the library", () => {
    expect(examTitle("Provincials", "Provincials", 2024, 1)).toBe("Provincials 2024");
    expect(examTitle("Collegiate", "Regionals", 2026, 2)).toBe("Collegiate Regionals 2026 (Set 2)");
  });
});
