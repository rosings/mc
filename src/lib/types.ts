export type Letter = "A" | "B" | "C" | "D";
export const LETTERS: Letter[] = ["A", "B", "C", "D"];

export interface PI {
  code: string;
  area: string;
  text: string;
}

export interface Question {
  n: number;
  stem: string;
  choices: Record<Letter, string>;
  answer: Letter;
  rationale: string;
  pi: PI | null;
  sources: string[];
  images?: string[];
}

export interface ExamMeta {
  id: string;
  cluster: string;
  level: string;
  stage: string;
  year: number;
  variant: number;
  title: string;
  questionCount: number;
  /** true for the user's own uploads (false for library exams) */
  uploaded?: boolean;
  /** file name of an uploaded PDF */
  sourceName?: string | null;
  createdAt?: string;
}

export interface Exam extends Omit<ExamMeta, "questionCount"> {
  testNumber?: string | null;
  questions: Question[];
}

export type Mode = "test" | "practice";

export interface Attempt {
  id: string;
  examId: string;
  mode: Mode;
  /** question numbers (Question.n) in the order presented */
  order: number[];
  answers: Record<number, Letter>;
  flags: number[];
  /** index into order */
  current: number;
  startedAt: number;
  finishedAt?: number;
  /** null = untimed */
  timeLimitSec: number | null;
  elapsedSec: number;
  /** true when this is a "retake incorrect" sub-quiz */
  subset?: boolean;
  /** for a sub-quiz: the attempt whose missed questions it retakes */
  retakeOf?: string;
  /** for a sub-quiz: the full-test attempt the chain of missed-question retakes started from */
  rootId?: string;
}
