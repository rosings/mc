import { describe, expect, it } from "vitest";
import { reducer, type Action } from "./attempt";
import type { Attempt } from "./types";

const start = (over: Partial<Attempt> = {}): Attempt => ({
  id: "a",
  examId: "x",
  mode: "test",
  order: [1, 2, 3],
  answers: {},
  trail: {},
  flags: [],
  current: 0,
  startedAt: 0,
  timeLimitSec: null,
  elapsedSec: 0,
  ...over,
});

const run = (a: Attempt, ...actions: Action[]) => actions.reduce(reducer, a);
const pick = (n: number, letter: "A" | "B" | "C" | "D"): Action => ({ type: "answer", n, letter });

describe("answer change tracking", () => {
  it("ignores changes made before the review screen is reached", () => {
    const a = run(start(), pick(1, "A"), pick(1, "B"), pick(1, "C"));
    expect(a.answers[1]).toBe("C");
    expect(a.trail).toEqual({});
  });

  it("records changes after review, starting from the answer held at review", () => {
    const a = run(start(), pick(1, "A"), pick(1, "B"), { type: "reviewed" }, pick(1, "C"), pick(1, "D"));
    expect(a.answers[1]).toBe("D");
    expect(a.trail).toEqual({ 1: ["B", "C", "D"] });
  });

  it("doesn't count answering a question that was blank at review, but does count changing it afterwards", () => {
    const a = run(start(), { type: "reviewed" }, pick(2, "A"));
    expect(a.answers[2]).toBe("A");
    expect(a.trail).toEqual({});
    const b = run(a, pick(2, "B"));
    expect(b.trail).toEqual({ 2: ["A", "B"] });
  });

  it("ignores re-picking the same answer", () => {
    const a = run(start({ answers: { 1: "A" }, reviewed: true }), pick(1, "A"));
    expect(a.trail).toEqual({});
  });

  it("doesn't record changes on older attempts that have no trail", () => {
    const a = run(start({ trail: undefined, answers: { 1: "A" }, reviewed: true }), pick(1, "B"));
    expect(a.answers[1]).toBe("B");
    expect(a.trail).toBeUndefined();
  });

  it("locks practice-mode answers once picked", () => {
    const a = run(start({ mode: "practice", reviewed: true }), pick(1, "A"), pick(1, "B"));
    expect(a.answers[1]).toBe("A");
    expect(a.trail).toEqual({});
  });
});
