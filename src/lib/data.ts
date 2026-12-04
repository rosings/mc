import type { Exam, ExamMeta } from "./types";

const base = import.meta.env.BASE_URL;
let catalog: Promise<ExamMeta[]> | null = null;
const exams = new Map<string, Promise<Exam>>();

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${base}${path}`);
  if (!res.ok) throw new Error(`Failed to load ${path} (${res.status})`);
  return res.json() as Promise<T>;
}

export function loadCatalog(): Promise<ExamMeta[]> {
  catalog ??= getJson<{ exams: ExamMeta[] }>("data/index.json").then((d) => d.exams);
  return catalog;
}

export function loadExam(id: string): Promise<Exam> {
  let p = exams.get(id);
  if (!p) {
    p = getJson<Exam>(`data/exams/${encodeURIComponent(id)}.json`);
    exams.set(id, p);
  }
  return p;
}

export function assetUrl(path: string): string {
  return `${base}${path}`;
}
