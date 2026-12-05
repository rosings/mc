/*
 * Pure text parsing for DECA MC exam PDFs (a TypeScript port of the original
 * pymupdf-based extractor). Input is a list of visual text lines in reading order;
 * output is questions + answer key. No PDF or DOM dependencies, so it is unit-testable.
 */
import type { Letter, PI } from "../types";

export interface Line {
  t: string;
  /** page index */
  p: number;
  /** top / bottom of the line, in PDF points from the top of the page */
  y0: number;
  y1: number;
  /** page height */
  ph: number;
}

export interface ParsedQuestion {
  n: number;
  stem: string;
  choices: Partial<Record<Letter, string>>;
  answer?: Letter;
  rationale?: string;
  pi?: PI | null;
  sources?: string[];
  images?: string[];
  /** layout positions, used for figure cropping */
  p: number;
  y0: number;
  pA?: number;
  yA?: number;
}

export interface KeyEntry {
  n: number;
  answer: Letter;
  rationale: string;
  pi: PI | null;
  sources: string[];
}

export const LETTERS: Letter[] = ["A", "B", "C", "D"];

export const FIGURE_WORDS =
  /\b(the (following|above|below) (table|chart|graph|figure|illustration|diagram|exhibit|information|income statement|balance sheet)|(table|chart|graph|figure|illustration|diagram|exhibit|information|data) (below|above|shown)|review the following|review the information)\b/i;

export function clean(s: string): string {
  s = s
    .replace(/�/g, "'")
    .replace(/ /g, " ")
    .replace(/‐/g, "-")
    .replace(//g, "•");
  return s.replace(/\s+/g, " ").trim();
}

const join = (parts: string[]) => clean(parts.join(" "));

const HEADER_RES = [
  /^Test\s+\d+\b/,
  /Copyright\s*©|Copyright\s+\(c\)|^Copyright/i,
  /^\d{1,3}$/, // page number
  /^[A-Z0-9 &+,\-—–/]*\bEXAM\b[A-Z0-9 &+,\-—–/]*(KEY)?\s*\d*$/,
  /^KEY\s*\d*$/,
  /^Posted online/i,
  /^\d{4}\s+HS/, // "2011 HS ICDC  MARKETING CLUSTER EXAM"
];

export function isHeader(t: string): boolean {
  return HEADER_RES.some((r) => r.test(t));
}

/* ------------------------------------------------------------------ questions */

const KEY_ENTRY = /^(\d{1,3})\s*\.\s*([A-D])\s*\.?$/;
const Q_START = /^(\d{1,3})\s*\.\s+(.*)$/;
const CHOICE = /^([A-D])\s*\.\s*(.*)$/;
const STOP_RE = /^(Test Number \d+|CAUTION:|These test questions were developed|\d{4} HS ICDC|SAMPLE$)/;
const PREAMBLE_RE = /^(Review|Read|Use|Refer to|Study|Look at|Consider)\b.*(following|below|information|questions?)/i;

export function findKeyStart(lines: Line[]): number {
  return lines.findIndex((l) => {
    const m = KEY_ENTRY.exec(l.t);
    return m !== null && Number(m[1]) === 1;
  });
}

/** 'A. foo   C. bar' -> ['A. foo', 'C. bar'] (only when the line starts with a choice). */
export function splitInlineChoices(t: string): string[] {
  if (!CHOICE.test(t)) return [t];
  const pieces: string[] = [];
  let last = 0;
  for (const m of t.matchAll(/\s+(?=[B-D]\.\s)/g)) {
    pieces.push(t.slice(last, m.index).trim());
    last = m.index + m[0].length;
  }
  pieces.push(t.slice(last).trim());
  const letters = pieces.map((p) => p[0]);
  if (pieces.length > 1 && pieces.every((p) => CHOICE.test(p)) && new Set(letters).size === letters.length) return pieces;
  return [t];
}

interface WorkingQuestion {
  n: number;
  stem: string[];
  choices: Partial<Record<Letter, string[]>>;
  p: number;
  y0: number;
  pA?: number;
  yA?: number;
}

export function parseQuestions(lines: Line[]): ParsedQuestion[] {
  const qs: WorkingQuestion[] = [];
  let cur: WorkingQuestion | null = null;
  let mode: "stem" | "pre" | Letter | null = null;
  let expected = 1;
  let started = false;
  let pending: string[] = [];
  let pendingPos: [number, number] = [0, 0];

  for (const l of lines) {
    const t = l.t;
    const m = Q_START.exec(t);
    const num = m ? Number(m[1]) : null;
    const text = m ? m[2] : t;
    if (num === expected && (cur === null || Object.keys(cur.choices).length >= 2)) {
      const stem = (pending.length ? [join(pending)] : []).concat(text);
      const [p0, y0] = pending.length ? pendingPos : [l.p, l.y0];
      pending = [];
      cur = { n: expected, stem, choices: {}, p: p0, y0 };
      qs.push(cur);
      mode = "stem";
      expected += 1;
      started = true;
      continue;
    }
    if (!started || !cur) continue;
    if (STOP_RE.test(t)) {
      started = false; // cover/back page reached; ignore until the next numbered question
      continue;
    }
    if (mode === "D" && PREAMBLE_RE.test(t)) {
      mode = "pre";
      pendingPos = [l.p, l.y0];
    }
    if (mode === "pre") {
      pending.push(t);
      continue;
    }
    for (const piece of splitInlineChoices(t)) {
      const cm = CHOICE.exec(piece);
      const letter = cm?.[1] as Letter | undefined;
      if (
        cm &&
        letter &&
        !(letter in cur.choices) &&
        ((mode === "stem" && letter === "A") || (mode !== null && (LETTERS as string[]).includes(mode)))
      ) {
        mode = letter;
        cur.choices[letter] = [cm[2]];
        if (letter === "A") {
          cur.pA = l.p;
          cur.yA = l.y0;
        }
      } else if (mode === "stem") {
        cur.stem.push(piece);
      } else if (mode) {
        cur.choices[mode]!.push(piece);
      }
    }
  }

  return qs.map((q) => ({
    n: q.n,
    stem: join(q.stem),
    choices: Object.fromEntries(
      (Object.keys(q.choices) as Letter[]).sort().map((k) => [k, join(q.choices[k]!)]),
    ) as Partial<Record<Letter, string>>,
    p: q.p,
    y0: q.y0,
    pA: q.pA,
    yA: q.yA,
  }));
}

/* ------------------------------------------------------------------ answer key */

const SOURCE_RE = /^SOURCE\s*:\s*(.*)$/i;
const PI_RE = /^([A-Z]{2,3})\s*:\s*(\d{3})\b\s*[-—–:]?\s*(.*)$/;

export function parseKey(lines: Line[]): Map<number, KeyEntry> {
  const raw = new Map<number, { n: number; answer: Letter; body: string[]; sources: string[][] }>();
  let cur: { n: number; answer: Letter; body: string[]; sources: string[][] } | null = null;
  let expected = 1;
  for (const l of lines) {
    const t = l.t;
    const m = KEY_ENTRY.exec(t);
    if (m && Number(m[1]) === expected) {
      cur = { n: expected, answer: m[2] as Letter, body: [], sources: [] };
      raw.set(expected, cur);
      expected += 1;
      continue;
    }
    if (!cur) continue;
    const sm = SOURCE_RE.exec(t);
    if (sm) cur.sources.push([sm[1]]);
    else if (cur.sources.length) cur.sources[cur.sources.length - 1].push(t);
    else cur.body.push(t);
  }

  const out = new Map<number, KeyEntry>();
  for (const e of raw.values()) {
    let sources = e.sources.map(join);
    let pi: PI | null = null;
    if (sources.length) {
      const pm = PI_RE.exec(sources[0]);
      if (pm) {
        pi = { code: `${pm[1]}:${pm[2]}`, area: pm[1], text: clean(pm[3]) };
        sources = sources.slice(1);
      } else {
        const gm = /^(.+?)\s+Grade\s+\d+$/.exec(sources[0]);
        if (gm) {
          // PFL style: "SOURCE: Saving Grade 12"
          pi = { code: "", area: gm[1], text: gm[1] };
          sources = sources.slice(1);
        }
      }
    }
    // PFL-2015 style: answer text / topic / "Rationale: ..."
    const body = e.body;
    const ri = body.findIndex((b) => b.toLowerCase().startsWith("rationale:"));
    let rationale: string;
    if (ri >= 0) {
      const pre = body.slice(0, ri);
      const rat = [body[ri].split(":").slice(1).join(":")].concat(body.slice(ri + 1));
      const topic = pre.slice(1).filter((p) => !["basic", "intermediate", "advanced"].includes(p.toLowerCase()));
      if (pi === null && topic.length) {
        const t0 = join(topic);
        const am = /^([A-Za-z ]+?)\s*[^A-Za-z ]/.exec(t0);
        let area = am ? am[1].trim() : "";
        if (area.toLowerCase().includes("knowledge") || area.split(/\s+/).length > 3) area = "";
        pi = { code: "", area, text: t0 };
      }
      rationale = (pre.length ? join(pre.slice(0, 1)) + ". " : "") + join(rat);
    } else {
      rationale = join(body);
    }
    out.set(e.n, { n: e.n, answer: e.answer, rationale, pi, sources });
  }
  return out;
}

/* ------------------------------------------------------------------ validation */

export function validate(qs: ParsedQuestion[]): string[] {
  if (!qs.length) return ["No questions were found."];
  const errs: string[] = [];
  for (const q of qs) {
    const letters = Object.keys(q.choices).sort().join("");
    if (letters !== "ABCD") errs.push(`Q${q.n}: choices ${letters || "missing"}`);
    if (!q.answer) errs.push(`Q${q.n}: no answer`);
    else if (!q.rationale) errs.push(`Q${q.n}: empty rationale`);
    if (!q.stem) errs.push(`Q${q.n}: empty stem`);
  }
  return errs;
}

/** Joins questions with their key entries. Returns the questions and a list of problems. */
export function assemble(questionLines: Line[], keyLines: Line[]): { questions: ParsedQuestion[]; errors: string[] } {
  const questions = parseQuestions(questionLines);
  const key = parseKey(keyLines);
  for (const q of questions) {
    const k = key.get(q.n);
    if (k) Object.assign(q, { answer: k.answer, rationale: k.rationale, pi: k.pi, sources: k.sources });
  }
  const errors = validate(questions);
  if (questions.length && key.size !== questions.length)
    errors.unshift(`Found ${questions.length} questions but ${key.size} answer-key entries.`);
  return { questions, errors };
}

/** Question numbers named in "Q12: …" errors. */
export function brokenQuestions(errors: string[]): Set<number> {
  const s = new Set<number>();
  for (const e of errors) {
    const m = /^Q(\d+):/.exec(e);
    if (m) s.add(Number(m[1]));
  }
  return s;
}
