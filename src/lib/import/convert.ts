/* Turns an exam PDF (and an optional separate answer-key PDF) into questions + detected metadata. */
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Question } from "../types";
import { detectMeta, type DetectedMeta } from "./meta";
import { assemble, brokenQuestions, findKeyStart, type ParsedQuestion } from "./parse";
import { docLines, figureRegions, pagesText, type FigureRegion } from "./pdf";

export interface Analysis {
  meta: DetectedMeta;
  /** usable questions (broken ones removed) */
  questions: ParsedQuestion[];
  /** every problem found, including ones that removed a question */
  errors: string[];
  /** question numbers left out because they couldn't be parsed */
  dropped: number[];
  regions: FigureRegion[];
  /** set when nothing usable could be read; explains why */
  fatal: string | null;
}

export async function analyze(
  doc: PDFDocumentProxy,
  keyDoc: PDFDocumentProxy | null,
  fileName: string,
  OPS: Record<string, number>,
): Promise<Analysis> {
  const n = doc.numPages;
  const meta = detectMeta(fileName, await pagesText(doc, [0, 1, n - 2, n - 1]));
  const empty = (fatal: string): Analysis => ({ meta, questions: [], errors: [], dropped: [], regions: [], fatal });

  const lines = await docLines(doc);
  if (lines.reduce((s, l) => s + l.t.length, 0) < 1000)
    return empty("This PDF has no text layer (it's a scanned image), so its questions can't be read. Try a text-based copy of the exam.");

  let questionLines = lines;
  let keyLines;
  if (keyDoc) {
    const kl = await docLines(keyDoc);
    const ks = findKeyStart(kl);
    if (ks < 0) return empty("Couldn't find the answer key in the key PDF (expected entries like \"1. B\").");
    keyLines = kl.slice(ks);
  } else {
    const ks = findKeyStart(lines);
    if (ks < 0)
      return empty("Couldn't find an answer key in this PDF. If the key is a separate file, upload both PDFs together.");
    questionLines = lines.slice(0, ks);
    keyLines = lines.slice(ks);
  }

  const { questions, errors } = assemble(questionLines, keyLines);
  if (!questions.length) return { ...empty("No numbered questions were found in this PDF."), errors };
  const bad = brokenQuestions(errors);
  const good = questions.filter((q) => !bad.has(q.n));
  if (!good.length) return { ...empty("None of the questions could be read completely."), errors };
  const regions = await figureRegions(doc, good, OPS);
  return { meta, questions: good, errors, dropped: [...bad].sort((a, b) => a - b), regions, fatal: null };
}

/** Strips layout fields and attaches figure images. */
export function toQuestions(qs: ParsedQuestion[], images: Map<number, string>): Question[] {
  return qs.map((q) => {
    const out: Question = {
      n: q.n,
      stem: q.stem,
      choices: q.choices as Question["choices"],
      answer: q.answer!,
      rationale: q.rationale ?? "",
      pi: q.pi ?? null,
      sources: q.sources ?? [],
    };
    const img = images.get(q.n);
    if (img) out.images = [img];
    return out;
  });
}
