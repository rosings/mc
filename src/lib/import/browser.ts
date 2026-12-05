/* Browser entry point for PDF conversion. Loaded on demand by the upload page. */
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { Question } from "../types";
import { analyze, toQuestions } from "./convert";
import type { DetectedMeta } from "./meta";
import { renderRegions } from "./pdf";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

// decoders, fonts, and color profiles that pdf.js fetches at run time (see vite.config.ts)
const assets = new URL(`${import.meta.env.BASE_URL}pdfjs/`, window.location.href).href;
const ASSETS = {
  wasmUrl: `${assets}wasm/`,
  standardFontDataUrl: `${assets}standard_fonts/`,
  iccUrl: `${assets}iccs/`,
  cMapUrl: `${assets}cmaps/`,
  cMapPacked: true,
};

export interface Converted {
  meta: DetectedMeta;
  questions: Question[];
  errors: string[];
  dropped: number[];
  fatal: string | null;
}

export async function convertPdf(main: File, key: File | null): Promise<Converted> {
  const tasks = [main, ...(key ? [key] : [])].map(async (f) => pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()), ...ASSETS }));
  const [mainTask, keyTask] = await Promise.all(tasks);
  try {
    const doc = await mainTask.promise;
    const keyDoc = keyTask ? await keyTask.promise : null;
    const a = await analyze(doc, keyDoc, main.name, pdfjs.OPS as unknown as Record<string, number>);
    const images = a.fatal ? new Map<number, string>() : await renderRegions(doc, a.regions);
    return { meta: a.meta, questions: toQuestions(a.questions, images), errors: a.errors, dropped: a.dropped, fatal: a.fatal };
  } finally {
    void mainTask.destroy();
    void keyTask?.destroy();
  }
}

/**
 * Groups the chosen files into exams: a file whose name mentions "key" is paired with
 * the exam file whose name best matches it (e.g. "Regionals_2024.pdf" + "Regionals_2024_Key.pdf").
 */
export function pairFiles(files: File[]): { main: File; key: File | null }[] {
  const isKey = (f: File) => /(^|[^a-z])key([^a-z]|$)|answer/i.test(f.name.replace(/\.pdf$/i, ""));
  const norm = (f: File) => f.name.toLowerCase().replace(/\.pdf$/, "").replace(/(answer[\s_-]*)?key|answers?/g, "").replace(/[^a-z0-9]/g, "");
  const keys = files.filter(isKey);
  const mains = files.filter((f) => !isKey(f));
  if (!mains.length) return keys.map((k) => ({ main: k, key: null })); // a lone key file may also hold the questions
  const out = mains.map((main) => ({ main, key: null as File | null }));
  for (const k of keys) {
    const target =
      out.find((o) => !o.key && norm(o.main) === norm(k)) ?? (out.length === 1 && !out[0].key ? out[0] : undefined);
    if (target) target.key = k;
    else out.push({ main: k, key: null });
  }
  return out;
}
