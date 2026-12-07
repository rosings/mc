import { loadExam } from "./data";
import { getHistory } from "./storage";
import { BANK_ID, type Attempt, type Exam, type Letter, type Question, type QuestionRef } from "./types";

/*
 * The missed & flagged question bank
 * ----------------------------------
 * Built from every finished attempt (full tests, missed-question retakes, and bank
 * quizzes). A question is in the bank once it has been missed (wrong or unanswered) or
 * marked for review, and counts as mastered after MASTERY_STREAK correct, unflagged
 * answers in a row. Bank quizzes mix questions from several tests: they are stored as
 * attempts with examId BANK_ID and `refs` mapping each quiz question number back to its
 * test, so their answers count toward the bank like any other attempt.
 */

export const MASTERY_STREAK = 2;

export interface BankEntry {
  key: string;
  ref: QuestionRef;
  q: Question;
  examName: string;
  cluster: string;
  /** times answered in finished attempts */
  seen: number;
  missed: number;
  flagged: number;
  /** correct, unflagged answers in a row, most recent last */
  streak: number;
  mastered: boolean;
  lastChosen: Letter | null;
  lastCorrect: boolean;
  lastSeen: number;
}

export function examName(e: { id?: string; cluster: string; title: string }) {
  return e.id === BANK_ID ? "Missed & Flagged Questions" : `${e.cluster} Exam (${e.title})`;
}

export const refKey = (r: QuestionRef) => `${r.examId}#${r.n}`;

function refOf(a: Attempt, n: number): QuestionRef {
  return a.refs?.[n] ?? { examId: a.examId, n };
}

/** Loads the given tests, skipping any that are no longer in the user's portal. */
async function loadExams(ids: Iterable<string>): Promise<Map<string, { exam: Exam; byN: Map<number, Question> }>> {
  const list = [...new Set(ids)].filter((id) => id !== BANK_ID);
  const loaded = await Promise.allSettled(list.map((id) => loadExam(id)));
  const out = new Map<string, { exam: Exam; byN: Map<number, Question> }>();
  loaded.forEach((r) => {
    if (r.status === "fulfilled") out.set(r.value.id, { exam: r.value, byN: new Map(r.value.questions.map((q) => [q.n, q])) });
  });
  return out;
}

/** Every question the user has missed or flagged, with its history. */
export async function loadBank(): Promise<BankEntry[]> {
  const history = getHistory()
    .filter((a) => a.finishedAt)
    .sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0));
  const exams = await loadExams(history.flatMap((a) => a.order.map((n) => refOf(a, n).examId)));

  const entries = new Map<string, BankEntry>();
  for (const a of history) {
    const flags = new Set(a.flags);
    for (const n of a.order) {
      const ref = refOf(a, n);
      const src = exams.get(ref.examId);
      const q = src?.byN.get(ref.n);
      if (!src || !q) continue;
      const key = refKey(ref);
      const chosen = a.answers[n] ?? null;
      const correct = chosen === q.answer;
      const flagged = flags.has(n);
      const e: BankEntry = entries.get(key) ?? {
        key,
        ref,
        q,
        examName: examName(src.exam),
        cluster: src.exam.cluster,
        seen: 0,
        missed: 0,
        flagged: 0,
        streak: 0,
        mastered: false,
        lastChosen: null,
        lastCorrect: false,
        lastSeen: 0,
      };
      e.seen += 1;
      if (!correct) e.missed += 1;
      if (flagged) e.flagged += 1;
      e.streak = correct && !flagged ? e.streak + 1 : 0;
      e.lastChosen = chosen;
      e.lastCorrect = correct;
      e.lastSeen = a.finishedAt ?? 0;
      entries.set(key, e);
    }
  }

  return [...entries.values()]
    .filter((e) => e.missed > 0 || e.flagged > 0)
    .map((e) => ({ ...e, mastered: e.streak >= MASTERY_STREAK }));
}

/** A quiz made of questions from several tests, numbered 1..k in the order of `refs`. */
export async function buildBankExam(refs: Record<number, QuestionRef>): Promise<Exam> {
  const exams = await loadExams(Object.values(refs).map((r) => r.examId));
  const questions: Question[] = [];
  for (const [vn, r] of Object.entries(refs)) {
    const src = exams.get(r.examId);
    const q = src?.byN.get(r.n);
    if (src && q) questions.push({ ...q, n: Number(vn), from: examName(src.exam) });
  }
  questions.sort((a, b) => a.n - b.n);
  return {
    id: BANK_ID,
    cluster: "Missed & Flagged",
    level: "",
    stage: "",
    year: 0,
    variant: 0,
    title: "Question Bank",
    questions,
    refs,
  };
}

/** The test (or bank quiz) an attempt was taken on. */
export function loadAttemptExam(a: Pick<Attempt, "examId" | "refs">): Promise<Exam> {
  return a.refs ? buildBankExam(a.refs) : loadExam(a.examId);
}
